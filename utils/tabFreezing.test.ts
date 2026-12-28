import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FREEZING_SETTINGS,
  getSettings,
  normalizeTabFreezingSettings,
} from './settings';
import { freezeIdleTabs } from './tabFreezing';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('tab freezing settings', () => {
  it('uses the expected default settings', () => {
    expect(normalizeTabFreezingSettings(undefined)).toEqual(
      DEFAULT_FREEZING_SETTINGS,
    );
  });

  it('migrates legacy Tab Freezer settings into TabCat settings', async () => {
    const set = vi.fn(async () => undefined);
    const remove = vi.fn(async () => undefined);

    stubBrowser({
      syncGet: async () => ({
        'tabcat:settings': { autoGroupNewTabs: false },
        enabled: true,
        freezeMode: 'placeholder',
        idleMinutes: 45,
        keepAudibleTabs: false,
        keepDirtyForms: true,
        keepPinnedTabs: true,
        scope: 'currentWindow',
        whitelist: 'notion.so',
      }),
      syncRemove: remove,
      syncSet: set,
    });

    const settings = await getSettings();

    expect(settings.freezing).toEqual({
      enabled: true,
      freezeMode: 'placeholder',
      idleMinutes: 45,
      keepAudibleTabs: false,
      keepDirtyForms: true,
      keepPinnedTabs: true,
      scope: 'currentWindow',
      whitelist: 'notion.so',
    });
    expect(settings.autoGroupNewTabs).toBe(false);
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({
        'tabcat:settings': expect.objectContaining({
          freezing: settings.freezing,
        }),
      }),
    );
    expect(remove).toHaveBeenCalled();
  });
});

describe('freezeIdleTabs', () => {
  it('freezes only tabs idle beyond the configured threshold', async () => {
    const now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const discard = vi.fn(async () => undefined);

    stubBrowser({
      settings: { freezing: { idleMinutes: 30 } },
      localValues: {
        'tab:1:openedAt': now - 31 * 60 * 1000,
        'tab:2:openedAt': now - 29 * 60 * 1000,
      },
      discard,
      tabs: [
        { active: false, id: 1, url: 'https://github.com/old' },
        { active: false, id: 2, url: 'https://github.com/recent' },
      ],
    });

    const result = await freezeIdleTabs();

    expect(result).toMatchObject({ checked: 2, frozen: 1, skipped: 1 });
    expect(discard).toHaveBeenCalledWith(1);
    expect(discard).not.toHaveBeenCalledWith(2);
  });

  it('skips protected tabs, whitelisted domains, and disabled settings', async () => {
    const discard = vi.fn(async () => undefined);
    const query = vi.fn(async () => [
      { active: false, id: 1, pinned: true, url: 'https://github.com/pinned' },
      { active: false, audible: true, id: 2, url: 'https://github.com/audio' },
      { active: false, id: 3, url: 'https://notion.so/page' },
      { active: true, id: 4, url: 'https://github.com/active' },
    ]);

    stubBrowser({
      settings: {
        freezing: {
          enabled: true,
          idleMinutes: 1,
          whitelist: 'notion.so',
        },
      },
      localValues: {
        'tab:1:openedAt': 0,
        'tab:2:openedAt': 0,
        'tab:3:openedAt': 0,
        'tab:4:openedAt': 0,
      },
      discard,
      query,
    });

    const result = await freezeIdleTabs();

    expect(result.frozen).toBe(0);
    expect(result.skipped).toBe(4);
    expect(discard).not.toHaveBeenCalled();

    vi.stubGlobal('browser', {
      ...browser,
      storage: {
        ...browser.storage,
        sync: {
          ...browser.storage.sync,
          get: vi.fn(async () => ({
            'tabcat:settings': { freezing: { enabled: false } },
          })),
        },
      },
    });

    const disabledResult = await freezeIdleTabs();
    expect(disabledResult).toMatchObject({ checked: 0, frozen: 0, skipped: 0 });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('groups frozen placeholders by their original URL before freezing', async () => {
    const now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);

    const frozenPlaceholderUrl =
      'chrome-extension://tabcat/frozen.html?url=https%3A%2F%2Fgithub.com%2Fold';
    const tabs = [
      { active: false, id: 1, url: frozenPlaceholderUrl, windowId: 1 },
      { active: false, id: 2, url: 'https://github.com/new', windowId: 1 },
    ];
    const localStore = new Map<string, unknown>([
      ['tab:2:openedAt', now - 2 * 60 * 1000],
      [
        'frozenTab:1',
        {
          frozenAt: now - 10_000,
          tabId: 1,
          title: 'GitHub old',
          url: 'https://github.com/old',
          windowId: 1,
        },
      ],
    ]);
    const query = vi.fn(async () => tabs);
    const group = vi.fn(async () => 10);
    const updateGroup = vi.fn(async () => undefined);
    const updateTab = vi.fn(async () => undefined);

    vi.stubGlobal('browser', {
      runtime: {
        getURL: (path: string) => `chrome-extension://tabcat${path}`,
      },
      storage: {
        local: {
          get: vi.fn(async (keys?: string | string[] | null) => {
            if (keys == null) return Object.fromEntries(localStore);
            const requestedKeys = Array.isArray(keys) ? keys : [keys];
            return Object.fromEntries(
              requestedKeys
                .filter((key) => localStore.has(key))
                .map((key) => [key, localStore.get(key)]),
            );
          }),
          remove: vi.fn(async () => undefined),
          set: vi.fn(async (values: Record<string, unknown>) => {
            Object.entries(values).forEach(([key, value]) => {
              localStore.set(key, value);
            });
          }),
        },
        sync: {
          get: vi.fn(async () => ({
            'tabcat:settings': {
              autoGroupNewTabs: true,
              arrangeTabsAfterGrouping: false,
              freezing: {
                enabled: true,
                freezeMode: 'placeholder',
                idleMinutes: 1,
                keepAudibleTabs: true,
                keepDirtyForms: true,
                keepPinnedTabs: true,
                scope: 'currentWindow',
                whitelist: '',
              },
            },
          })),
        },
      },
      tabGroups: {
        query: vi.fn(async () => []),
        update: updateGroup,
      },
      tabs: {
        group,
        query,
        sendMessage: vi.fn(async () => undefined),
        update: updateTab,
      },
    });

    const result = await freezeIdleTabs();

    expect(result).toMatchObject({ checked: 2, frozen: 1, skipped: 1 });
    expect(group).toHaveBeenCalledWith({ tabIds: [1, 2] });
    expect(updateGroup).toHaveBeenCalledWith(10, {
      collapsed: false,
      color: 'orange',
      title: 'github.com',
    });
    expect(updateTab).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ url: expect.stringContaining('/frozen.html') }),
    );
  });
});

function stubBrowser({
  discard = vi.fn(async () => undefined),
  localValues = {},
  query,
  settings = {},
  syncGet = async () => ({ 'tabcat:settings': settings }),
  syncRemove = vi.fn(async () => undefined),
  syncSet = vi.fn(async () => undefined),
  tabs = [],
}: {
  discard?: ReturnType<typeof vi.fn>;
  localValues?: Record<string, unknown>;
  query?: ReturnType<typeof vi.fn>;
  settings?: unknown;
  syncGet?: () => Promise<Record<string, unknown>>;
  syncRemove?: ReturnType<typeof vi.fn>;
  syncSet?: ReturnType<typeof vi.fn>;
  tabs?: unknown[];
}) {
  const localStore = new Map(Object.entries(localValues));
  const tabsQuery = query || vi.fn(async () => tabs);
  const browserStub = {
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[] | null) => {
          if (keys == null) return Object.fromEntries(localStore);
          const requestedKeys = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(
            requestedKeys
              .filter((key) => localStore.has(key))
              .map((key) => [key, localStore.get(key)]),
          );
        }),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.entries(values).forEach(([key, value]) => {
            localStore.set(key, value);
          });
        }),
        remove: vi.fn(async () => undefined),
      },
      sync: {
        get: vi.fn(syncGet),
        remove: syncRemove,
        set: syncSet,
      },
    },
    tabs: {
      discard,
      query: tabsQuery,
      sendMessage: vi.fn(async () => undefined),
    },
  };

  vi.stubGlobal('browser', browserStub);
  return browserStub;
}
