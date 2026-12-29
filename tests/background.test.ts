import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('automatic grouping events', () => {
  it('creates a ChatHub group from catch-all pages on navigation without regrouping twice', async () => {
    const { tabs, updated, group, queryGroups } = await startBackground();
    tabs[0].url = 'https://app.chathub.gg/';
    tabs[1].url = 'https://chathub.gg/translator';
    tabs[1].groupId = 10;
    queryGroups.mockResolvedValue([
      { id: 10, title: '未分组', windowId: 7, collapsed: false, color: 'grey' },
    ]);

    updated.emit(2, { status: 'loading' }, { ...tabs[1] });
    updated.emit(2, { status: 'complete' }, { ...tabs[1] });

    await vi.waitFor(() => expect(browser.tabGroups.update).toHaveBeenCalledWith(99, expect.objectContaining({ title: 'chathub.gg' })));
    expect(group).toHaveBeenCalledExactlyOnceWith({ tabIds: [2, 1] });
    expect(tabs.map((tab) => tab.groupId)).toEqual([99, 99]);
  });

  it('joins the apple.com group when App Store Connect is still loading', async () => {
    const { tabs, updated } = await startBackground();

    updated.emit(2, { status: 'loading', url: tabs[1].url }, { ...tabs[1] });

    await vi.waitFor(() => expect(tabs[1].groupId).toBe(10));
  });

  it('groups a created tab without waiting for a complete event', async () => {
    const { created, tabs } = await startBackground();

    created.emit({ ...tabs[1] });

    await vi.waitFor(() => expect(tabs[1].groupId).toBe(10));
  });

  it('joins a new tab to a group whose existing tab is a frozen placeholder', async () => {
    const { created, tabs } = await startBackground({}, {
      'frozenTab:1': {
        tabId: 1,
        title: 'Apple developer',
        url: 'https://developer.apple.com/account',
        windowId: 7,
      },
    });
    tabs[0].url = 'chrome-extension://test/frozen.html?url=https%3A%2F%2Fdeveloper.apple.com%2Faccount';

    created.emit({ ...tabs[1] });

    await vi.waitFor(() => expect(tabs[1].groupId).toBe(10));
  });

  it.each([
    { url: 'https://appstoreconnect.apple.com/apps/123' },
    { status: 'loading' },
    { status: 'complete' },
  ])('groups on a navigation update %j', async (changeInfo) => {
    const { tabs, updated } = await startBackground();

    updated.emit(2, changeInfo, { ...tabs[1] });

    await vi.waitFor(() => expect(tabs[1].groupId).toBe(10));
  });

  it('does not group again when queued events carry an old ungrouped snapshot', async () => {
    const { group, tabs, updated } = await startBackground();
    const snapshot = { ...tabs[1] };

    updated.emit(2, { status: 'complete' }, snapshot);
    updated.emit(2, { status: 'complete' }, snapshot);

    await vi.waitFor(() => expect(tabs[1].groupId).toBe(10));
    expect(group).toHaveBeenCalledTimes(1);
  });

  it('preserves a manual group assignment made before the queued operation runs', async () => {
    const { group, tabs, updated } = await startBackground();

    updated.emit(2, { status: 'complete' }, { ...tabs[1] });
    tabs[1].groupId = 42;

    await vi.waitFor(() => expect(browser.tabs.query).toHaveBeenCalled());
    expect(tabs[1].groupId).toBe(42);
    expect(group).not.toHaveBeenCalled();
  });

  it('uses the current URL if the tab navigates before its queued operation runs', async () => {
    const { group, tabs, updated } = await startBackground();

    updated.emit(2, { status: 'complete' }, { ...tabs[1] });
    tabs[1].url = 'https://example.com';

    await vi.waitFor(() => expect(browser.tabs.query).toHaveBeenCalled());
    expect(tabs[1].groupId).toBe(-1);
    expect(group).not.toHaveBeenCalled();
  });

  it.each([
    { autoGroupNewTabs: false },
    { ignoredDomains: ['apple.com'] },
    { domainRules: [{ action: 'ignore', enabled: true, id: 'apple', matchMode: 'rootDomain', pattern: 'apple.com', value: '' }] },
  ])('respects grouping settings %j', async (settings) => {
    const { group, tabs, updated } = await startBackground(settings);

    updated.emit(2, { status: 'complete' }, { ...tabs[1] });

    await vi.waitFor(() => expect(browser.storage.sync.get).toHaveBeenCalled());
    expect(tabs[1].groupId).toBe(-1);
    expect(group).not.toHaveBeenCalled();
  });

  it('ignores title and group updates without navigation', async () => {
    const { group, tabs, updated } = await startBackground();

    updated.emit(2, { title: 'App Store Connect' }, { ...tabs[1] });
    updated.emit(2, { groupId: -1 }, { ...tabs[1] });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(group).not.toHaveBeenCalled();
    expect(browser.storage.sync.get).not.toHaveBeenCalled();
  });
});

async function startBackground(
  settings = {},
  localValues: Record<string, unknown> = {},
) {
  const tabs = [
    { id: 1, groupId: 10, windowId: 7, url: 'https://developer.apple.com/account' },
    {
      id: 2,
      groupId: -1,
      windowId: 7,
      url: 'https://appstoreconnect.apple.com/apps/123/distribution/subscriptions/456',
    },
  ];
  const updated = createEvent();
  const created = createEvent();
  const activated = createEvent();
  const removed = createEvent();
  const installed = createEvent();
  const startup = createEvent();
  const alarm = createEvent();
  const focusChanged = createEvent();
  const idleStateChanged = createEvent();
  const localStorage = new Map<string, unknown>(Object.entries(localValues));
  const queryGroups = vi.fn(async (): Promise<Array<{
    id: number; title: string; windowId: number; collapsed: boolean; color: string;
  }>> => []);
  const group = vi.fn(async ({ groupId = 99, tabIds }: { groupId?: number; tabIds: number[] }) => {
    for (const tab of tabs) {
      if (tabIds.includes(tab.id)) tab.groupId = groupId;
    }
    return groupId;
  });

  vi.stubGlobal('browser', {
    commands: { onCommand: createEvent() },
    runtime: {
      getURL: (path: string) => `chrome-extension://test${path}`,
      onInstalled: installed,
      onMessage: createEvent(),
      onStartup: startup,
    },
    alarms: {
      create: vi.fn(async () => undefined),
      onAlarm: alarm,
    },
    idle: {
      onStateChanged: idleStateChanged,
      queryState: vi.fn(async () => 'active'),
      setDetectionInterval: vi.fn(),
    },
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[] | null) => {
          if (keys == null) return Object.fromEntries(localStorage);
          const selectedKeys = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(
            selectedKeys
              .filter((key) => localStorage.has(key))
              .map((key) => [key, localStorage.get(key)]),
          );
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            localStorage.delete(key);
          }
        }),
        set: vi.fn(async (values: Record<string, unknown>) => {
          Object.entries(values).forEach(([key, value]) => {
            localStorage.set(key, value);
          });
        }),
      },
      sync: {
        get: vi.fn(async () => ({ 'tabcat:settings': settings })),
        remove: vi.fn(async () => undefined),
        set: vi.fn(async () => undefined),
      },
    },
    windows: { onFocusChanged: focusChanged },
    tabGroups: {
      query: queryGroups,
      update: vi.fn(async () => undefined),
    },
    tabs: {
      discard: vi.fn(async () => undefined),
      get: vi.fn(async (id: number) => ({ ...tabs.find((tab) => tab.id === id)! })),
      group,
      onActivated: activated,
      onCreated: created,
      onRemoved: removed,
      onUpdated: updated,
      query: vi.fn(async () => tabs.map((tab) => ({ ...tab }))),
      sendMessage: vi.fn(async () => undefined),
      update: vi.fn(async () => undefined),
    },
  });
  vi.stubGlobal('defineBackground', (initialize: () => void) => initialize);
  const { default: initialize } = await import('../entrypoints/background');
  (initialize as unknown as () => void)();

  return { created, group, queryGroups, tabs, updated };
}

function createEvent() {
  const listeners: Array<(...args: any[]) => unknown> = [];
  return {
    addListener: (listener: (...args: any[]) => unknown) => listeners.push(listener),
    emit: (...args: any[]) => listeners.forEach((listener) => listener(...args)),
  };
}
