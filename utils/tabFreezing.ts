import {
  getSettings,
  normalizeTabFreezingSettings,
  saveSettings,
  type TabFreezingSettings,
} from './settings';
import { groupCurrentWindowTabs } from './tabGrouping';

const CHECK_ALARM = 'tabcat-freezer-check';
const CHECK_PERIOD_MINUTES = 1;
const FROZEN_TAB_PREFIX = 'frozenTab:';
const FROZEN_TAB_RECOVERY_WINDOW_MS = 15_000;
const USAGE_STATS_PREFIX = 'usageStats:';
const ACTIVE_USAGE_SESSION_KEY = 'activeUsageSession';
const USAGE_RETENTION_DAYS = 31;
const MAX_USAGE_SLICE_MS = 5 * 60 * 1000;
const USER_IDLE_DETECTION_SECONDS = 60;

type FreezableTab = {
  active?: boolean;
  audible?: boolean;
  discarded?: boolean;
  id?: number;
  incognito?: boolean;
  index?: number;
  pinned?: boolean;
  title?: string;
  url?: string;
  windowId?: number;
};

export interface FreezeResult {
  checked: number;
  frozen: number;
  scope: TabFreezingSettings['scope'];
  skipped: number;
}

export interface UsageItem {
  host: string;
  milliseconds: number;
}

export interface FreezingState {
  discardedCount: number;
  settings: TabFreezingSettings;
  tabCount: number;
  todayUsage: UsageItem[];
}

let usageRefreshQueue: Promise<void> = Promise.resolve();

export function initializeTabFreezing(): void {
  browser.runtime.onInstalled.addListener(() => {
    void initializeInstalledState().catch((error) => {
      console.error('Failed to initialize TabCat freezing.', error);
    });
  });

  browser.runtime.onStartup.addListener(() => {
    void initializeInstalledState().catch((error) => {
      console.error('Failed to restore TabCat freezing.', error);
    });
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== CHECK_ALARM) return;

    void queueUsageRefresh();
    void freezeIdleTabs();
    void cleanupOldUsageStats();
  });

  browser.tabs.onActivated.addListener(({ tabId }) => {
    void queueUsageRefresh();
    void markTabOpened(tabId);
  });

  browser.tabs.onCreated.addListener((tab) => {
    void markTabOpened(tab.id);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void queueUsageRefresh();
    void removeTabRecord(tabId);
    void markFrozenTabClosed(tabId);
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === 'string') {
      void queueUsageRefresh();
    }

    if (
      typeof changeInfo.url === 'string' &&
      !isFrozenPlaceholderUrl(changeInfo.url) &&
      isFreezableUrl(changeInfo.url)
    ) {
      void removeFrozenTabRecord(tabId);
    }
  });

  browser.windows.onFocusChanged.addListener(() => {
    void queueUsageRefresh();
  });

  browser.idle.onStateChanged.addListener(() => {
    void queueUsageRefresh();
  });

  void ensureAlarm().catch((error) => {
    console.error('Failed to create TabCat freezing alarm.', error);
  });
}

export function handleTabFreezingMessage(
  message: unknown,
): Promise<unknown> | undefined {
  if (!message || typeof message !== 'object') return undefined;

  const type = (message as { type?: unknown }).type;

  if (type === 'tabcat:get-freezing-state') {
    return getFreezingState();
  }

  if (type === 'tabcat:save-freezing-settings') {
    return saveTabFreezingSettings(
      (message as { settings?: unknown }).settings,
    );
  }

  if (type === 'tabcat:freeze-now') {
    return freezeIdleTabs();
  }

  return undefined;
}

export async function getFreezingState(): Promise<FreezingState> {
  const settings = (await getSettings()).freezing;
  const tabs = await getTabsForScope(settings.scope);

  return {
    discardedCount: tabs.filter((tab) => tab.discarded).length,
    settings,
    tabCount: tabs.length,
    todayUsage: await getTodayUsageStats(),
  };
}

export async function saveTabFreezingSettings(
  value: unknown,
): Promise<TabFreezingSettings> {
  const settings = normalizeTabFreezingSettings(value);
  const savedSettings = await saveSettings({ freezing: settings });
  return savedSettings.freezing;
}

export async function freezeIdleTabs(): Promise<FreezeResult> {
  const allSettings = await getSettings();
  const settings = allSettings.freezing;

  if (!settings.enabled) {
    return {
      checked: 0,
      frozen: 0,
      scope: settings.scope,
      skipped: 0,
    };
  }

  const tabs = await getTabsForScope(settings.scope);
  const tabIds = tabs
    .map((tab) => tab.id)
    .filter((tabId): tabId is number => typeof tabId === 'number');
  const openedAtByKey = tabIds.length
    ? await browser.storage.local.get(tabIds.map(tabKey))
    : {};
  const now = Date.now();
  const maxIdleMs = settings.idleMinutes * 60 * 1000;
  let skipped = 0;
  const candidates: FreezableTab[] = [];

  for (const tab of tabs) {
    if (typeof tab.id !== 'number' || !isBasicFreezeCandidate(tab, settings)) {
      skipped += 1;
      continue;
    }

    const openedAt = Number(openedAtByKey[tabKey(tab.id)]) || now;

    if (now - openedAt < maxIdleMs) {
      skipped += 1;
      continue;
    }

    if (settings.keepDirtyForms && (await hasDirtyForm(tab.id))) {
      skipped += 1;
      continue;
    }

    candidates.push(tab);
  }

  if (candidates.length && allSettings.autoGroupNewTabs) {
    try {
      await groupCurrentWindowTabs({
        saveUndo: false,
        scope: settings.scope,
        urlOverrides: await getFrozenUrlOverrides(settings.scope),
      });
    } catch {
      // A grouping failure should not prevent an idle page from being frozen.
    }
  }

  let frozen = 0;
  for (const tab of candidates) {
    try {
      await freezeTab(tab, settings);
      frozen += 1;
    } catch {
      skipped += 1;
    }
  }

  return {
    checked: tabs.length,
    frozen,
    scope: settings.scope,
    skipped,
  };
}

async function initializeInstalledState(): Promise<void> {
  const settings = await getSettings();
  await syncExistingTabs();
  await recoverFrozenTabs();
  if (settings.autoGroupNewTabs) {
    await groupExistingFrozenTabs(settings.freezing.scope);
  }
  await queueUsageRefresh();
  await cleanupOldUsageStats();
  await ensureAlarm();
}

async function markTabOpened(tabId: number | undefined, openedAt = Date.now()) {
  if (typeof tabId !== 'number' || tabId < 0) return;

  await browser.storage.local.set({ [tabKey(tabId)]: openedAt });
}

async function removeTabRecord(tabId: number): Promise<void> {
  await browser.storage.local.remove(tabKey(tabId));
}

function tabKey(tabId: number): string {
  return `tab:${tabId}:openedAt`;
}

function frozenTabKey(tabId: number): string {
  return `${FROZEN_TAB_PREFIX}${tabId}`;
}

function isBasicFreezeCandidate(
  tab: FreezableTab,
  settings: TabFreezingSettings,
): boolean {
  if (
    typeof tab.id !== 'number' ||
    tab.active ||
    tab.discarded ||
    tab.incognito
  ) {
    return false;
  }

  if (settings.keepPinnedTabs && tab.pinned) return false;
  if (settings.keepAudibleTabs && tab.audible) return false;
  if (!isFreezableUrl(tab.url)) return false;
  if (isWhitelisted(tab.url, settings.whitelist)) return false;

  return true;
}

function isFreezableUrl(url: string | undefined): boolean {
  return typeof url === 'string' && /^https?:/i.test(url);
}

function getUsageHost(url: string | undefined): string {
  if (!isFreezableUrl(url)) return '';

  try {
    return new URL(url as string).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function getDateKey(timestamp = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function usageStatsKey(dateKey = getDateKey()): string {
  return `${USAGE_STATS_PREFIX}${dateKey}`;
}

function getNextLocalDayStart(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

async function getActiveUsageCandidate(): Promise<{
  host: string;
  startedAt?: number;
  tabId: number;
  url?: string;
  windowId?: number;
} | null> {
  if (await isUserIdle()) return null;

  const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0];
  const host = tab ? getUsageHost(tab.url) : '';

  if (!tab || typeof tab.id !== 'number' || !host) return null;

  return {
    host,
    tabId: tab.id,
    url: tab.url,
    windowId: tab.windowId,
  };
}

async function isUserIdle(): Promise<boolean> {
  try {
    const state = await browser.idle.queryState(USER_IDLE_DETECTION_SECONDS);
    return state === 'idle' || state === 'locked';
  } catch {
    return false;
  }
}

async function addUsageDuration(
  host: string,
  startedAt: unknown,
  endedAt: unknown,
): Promise<void> {
  const start = Number(startedAt);
  const end = Number(endedAt);

  if (!host || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return;
  }

  let cursor = start;

  while (cursor < end) {
    const dateKey = getDateKey(cursor);
    const sliceEnd = Math.min(end, getNextLocalDayStart(cursor));
    const key = usageStatsKey(dateKey);
    const stored = await browser.storage.local.get(key);
    const stats =
      stored[key] && typeof stored[key] === 'object'
        ? (stored[key] as Record<string, number>)
        : {};

    stats[host] = Math.max(0, Number(stats[host]) || 0) + sliceEnd - cursor;
    await browser.storage.local.set({ [key]: stats });
    cursor = sliceEnd;
  }
}

async function refreshActiveUsageSession(): Promise<void> {
  const now = Date.now();
  const stored = await browser.storage.local.get(ACTIVE_USAGE_SESSION_KEY);
  const session = stored[ACTIVE_USAGE_SESSION_KEY];
  const candidate = await getActiveUsageCandidate();

  if (isActiveUsageSession(session)) {
    const elapsedMs = now - session.startedAt;
    const endedAt = now - Math.max(0, elapsedMs - MAX_USAGE_SLICE_MS);
    await addUsageDuration(session.host, session.startedAt, endedAt);
  }

  if (candidate) {
    await browser.storage.local.set({
      [ACTIVE_USAGE_SESSION_KEY]: {
        ...candidate,
        startedAt: now,
      },
    });
    return;
  }

  await browser.storage.local.remove(ACTIVE_USAGE_SESSION_KEY);
}

function queueUsageRefresh(): Promise<void> {
  usageRefreshQueue = usageRefreshQueue
    .then(refreshActiveUsageSession, refreshActiveUsageSession)
    .catch(() => undefined);

  return usageRefreshQueue;
}

function isActiveUsageSession(
  session: unknown,
): session is { host: string; startedAt: number } {
  return Boolean(
    session &&
      typeof session === 'object' &&
      typeof (session as { host?: unknown }).host === 'string' &&
      typeof (session as { startedAt?: unknown }).startedAt === 'number',
  );
}

async function getTodayUsageStats(): Promise<UsageItem[]> {
  await queueUsageRefresh();
  const key = usageStatsKey();
  const stored = await browser.storage.local.get([key, ACTIVE_USAGE_SESSION_KEY]);
  const stats =
    stored[key] && typeof stored[key] === 'object'
      ? { ...(stored[key] as Record<string, number>) }
      : {};
  const session = stored[ACTIVE_USAGE_SESSION_KEY];
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  if (isActiveUsageSession(session)) {
    const currentSessionMs = getUsageSliceDurationMs(
      Math.max(session.startedAt, todayStart.getTime()),
      Date.now(),
    );
    stats[session.host] = Math.max(0, Number(stats[session.host]) || 0) + currentSessionMs;
  }

  return Object.entries(stats)
    .map(([host, milliseconds]) => ({
      host,
      milliseconds: Math.max(0, Math.round(Number(milliseconds) || 0)),
    }))
    .filter((item) => item.host && item.milliseconds > 0)
    .sort((a, b) => b.milliseconds - a.milliseconds);
}

function getUsageSliceDurationMs(startedAt: unknown, endedAt: unknown): number {
  const start = Number(startedAt);
  const end = Number(endedAt);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }

  return Math.min(end - start, MAX_USAGE_SLICE_MS);
}

async function cleanupOldUsageStats(): Promise<void> {
  const stored = await browser.storage.local.get(null);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - USAGE_RETENTION_DAYS);
  const cutoffKey = getDateKey(cutoff.getTime());
  const keysToRemove = Object.keys(stored).filter(
    (key) =>
      key.startsWith(USAGE_STATS_PREFIX) &&
      key.slice(USAGE_STATS_PREFIX.length) < cutoffKey,
  );

  if (keysToRemove.length) {
    await browser.storage.local.remove(keysToRemove);
  }
}

function getWhitelistEntries(value: string): string[] {
  return value
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function isWhitelisted(url: string | undefined, whitelist: string): boolean {
  const entries = getWhitelistEntries(whitelist);

  if (!entries.length || !url) return false;

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    return false;
  }

  const host = parsedUrl.hostname.toLowerCase();
  const fullUrl = parsedUrl.href.toLowerCase();

  return entries.some((entry) => {
    const rule = entry.toLowerCase();

    if (rule.includes('://') || rule.includes('/')) {
      return fullUrl.includes(rule);
    }

    if (rule.startsWith('*.')) {
      const domain = rule.slice(2);
      return host === domain || host.endsWith(`.${domain}`);
    }

    return host === rule || host.endsWith(`.${rule}`);
  });
}

async function hasDirtyForm(tabId: number): Promise<boolean> {
  try {
    const response = await browser.tabs.sendMessage(tabId, {
      type: 'tabcat:has-dirty-form',
    });
    return Boolean(response && (response as { dirty?: unknown }).dirty);
  } catch {
    return false;
  }
}

function getFrozenUrl(tab: FreezableTab): string {
  const title = tab.title || tab.url || 'Page';
  return browser.runtime.getURL(
    `/frozen.html?url=${encodeURIComponent(tab.url || '')}&title=${encodeURIComponent(title)}`,
  );
}

function isFrozenPlaceholderUrl(url: string | undefined): boolean {
  return (
    typeof url === 'string' &&
    url.startsWith(browser.runtime.getURL('/frozen.html'))
  );
}

async function rememberFrozenTab(tab: FreezableTab): Promise<void> {
  if (typeof tab.id !== 'number' || typeof tab.url !== 'string') return;

  await browser.storage.local.set({
    [frozenTabKey(tab.id)]: {
      frozenAt: Date.now(),
      index: tab.index,
      pinned: Boolean(tab.pinned),
      tabId: tab.id,
      title: tab.title || tab.url,
      url: tab.url,
      windowId: tab.windowId,
    },
  });
}

async function removeFrozenTabRecord(tabId: number): Promise<void> {
  await browser.storage.local.remove(frozenTabKey(tabId));
}

async function markFrozenTabClosed(tabId: number): Promise<void> {
  const key = frozenTabKey(tabId);
  const stored = await browser.storage.local.get(key);
  const record = stored[key];

  if (!isFrozenRecord(record)) return;

  await browser.storage.local.set({
    [key]: {
      ...record,
      closedAt: Date.now(),
    },
  });
}

async function freezeTab(
  tab: FreezableTab,
  settings: TabFreezingSettings,
): Promise<void> {
  if (typeof tab.id !== 'number') return;

  if (settings.freezeMode === 'placeholder') {
    await rememberFrozenTab(tab);
    await browser.tabs.update(tab.id, { url: getFrozenUrl(tab) });
    return;
  }

  await browser.tabs.discard(tab.id);
}

async function getTabsForScope(
  scope: TabFreezingSettings['scope'],
): Promise<FreezableTab[]> {
  if (scope === 'currentWindow') {
    return browser.tabs.query({ lastFocusedWindow: true });
  }

  return browser.tabs.query({});
}

async function groupExistingFrozenTabs(
  scope: TabFreezingSettings['scope'],
): Promise<void> {
  const urlOverrides = await getFrozenUrlOverrides(scope);

  if (!Object.keys(urlOverrides).length) return;

  await groupCurrentWindowTabs({
    saveUndo: false,
    scope,
    urlOverrides,
  });
}

async function getFrozenUrlOverrides(
  scope: TabFreezingSettings['scope'],
): Promise<Record<number, string>> {
  return getFrozenUrlOverridesForTabs(await getTabsForScope(scope));
}

export async function getFrozenUrlOverridesForTabs(
  tabs: Array<Pick<FreezableTab, 'id' | 'url'>>,
): Promise<Record<number, string>> {
  const tabIds = tabs
    .map((tab) => tab.id)
    .filter((tabId): tabId is number => typeof tabId === 'number');

  if (!tabIds.length) return {};

  const stored = await browser.storage.local.get(tabIds.map(frozenTabKey));
  const urlOverrides: Record<number, string> = {};

  for (const tab of tabs) {
    const record =
      typeof tab.id === 'number' ? stored[frozenTabKey(tab.id)] : undefined;

    if (
      typeof tab.id !== 'number' ||
      !isFrozenPlaceholderUrl(tab.url) ||
      !isFrozenRecord(record)
    ) {
      continue;
    }

    urlOverrides[tab.id] = record.url;
  }

  return urlOverrides;
}

async function syncExistingTabs(): Promise<void> {
  const tabs = await browser.tabs.query({});
  const now = Date.now();
  const entries: Record<string, number> = {};

  for (const tab of tabs) {
    if (typeof tab.id === 'number') {
      entries[tabKey(tab.id)] = now;
    }
  }

  if (Object.keys(entries).length) {
    await browser.storage.local.set(entries);
  }
}

async function recoverFrozenTabs(): Promise<void> {
  const stored = await browser.storage.local.get(null);
  const records = Object.values(stored).filter(
    (value): value is FrozenRecord => isFrozenRecord(value),
  );

  if (!records.length) return;

  const tabs = await browser.tabs.query({});
  const liveTabsById = new Map(
    tabs
      .filter((tab) => typeof tab.id === 'number')
      .map((tab) => [tab.id as number, tab]),
  );
  const now = Date.now();

  for (const record of records) {
    const liveTab = liveTabsById.get(record.tabId);

    if (liveTab) {
      if (isFrozenPlaceholderUrl(liveTab.url)) continue;

      if (isFreezableUrl(liveTab.url)) {
        await browser.storage.local.remove(frozenTabKey(record.tabId));
        continue;
      }

      try {
        await browser.tabs.update(record.tabId, { url: getFrozenUrl(record) });
        continue;
      } catch {
        await browser.storage.local.remove(frozenTabKey(record.tabId));
      }
    }

    if (
      record.closedAt &&
      now - record.closedAt > FROZEN_TAB_RECOVERY_WINDOW_MS
    ) {
      await browser.storage.local.remove(frozenTabKey(record.tabId));
      continue;
    }

    try {
      const restoredTab = await browser.tabs.create({
        active: false,
        index: record.index,
        pinned: record.pinned,
        url: getFrozenUrl(record),
        windowId: record.windowId,
      });

      await browser.storage.local.remove(frozenTabKey(record.tabId));
      if (typeof restoredTab.id === 'number') {
        await browser.storage.local.set({
          [frozenTabKey(restoredTab.id)]: {
            ...record,
            index: restoredTab.index,
            tabId: restoredTab.id,
            windowId: restoredTab.windowId,
          },
        });
      }
    } catch {
      try {
        const restoredTab = await browser.tabs.create({
          active: false,
          pinned: record.pinned,
          url: getFrozenUrl(record),
        });

        await browser.storage.local.remove(frozenTabKey(record.tabId));
        if (typeof restoredTab.id === 'number') {
          await browser.storage.local.set({
            [frozenTabKey(restoredTab.id)]: {
              ...record,
              index: restoredTab.index,
              tabId: restoredTab.id,
              windowId: restoredTab.windowId,
            },
          });
        }
      } catch {
        await browser.storage.local.remove(frozenTabKey(record.tabId));
      }
    }
  }
}

type FrozenRecord = {
  closedAt?: number;
  index?: number;
  pinned?: boolean;
  tabId: number;
  title: string;
  url: string;
  windowId?: number;
};

function isFrozenRecord(
  record: unknown,
): record is FrozenRecord {
  return Boolean(
    record &&
      typeof record === 'object' &&
      typeof (record as { tabId?: unknown }).tabId === 'number' &&
      typeof (record as { url?: unknown }).url === 'string' &&
      /^https?:/i.test((record as { url: string }).url),
  );
}

async function ensureAlarm(): Promise<void> {
  await browser.alarms.create(CHECK_ALARM, {
    delayInMinutes: CHECK_PERIOD_MINUTES,
    periodInMinutes: CHECK_PERIOD_MINUTES,
  });
  browser.idle.setDetectionInterval(USER_IDLE_DETECTION_SECONDS);
}
