import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./native-bridge', () => ({ startNativeBridge: vi.fn() }));
vi.mock('./runtime-routes', () => ({ listenToRuntimeRoutes: vi.fn() }));
vi.mock('./tab-previews', () => ({ createTabPreviews: () => ({}) }));

function event<T extends unknown[]>() {
  const listeners: Array<(...args: T) => void> = [];
  return {
    addListener: (callback: (...args: T) => void) => listeners.push(callback),
    fire: (...args: T) => {
      for (const listener of listeners) listener(...args);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function installBackground() {
  const ignored = { addListener: vi.fn() };
  const tab = { id: 42, windowId: 7, url: 'https://example.org/', active: true };
  const tabs = {
    onCreated: event<[typeof tab & { pendingUrl?: string }]>(),
    onActivated: event<[{ tabId: number; windowId: number }]>(),
    onUpdated: event<[number, { url: string }, typeof tab]>(),
    onRemoved: event<[number, { windowId: number; isWindowClosing: boolean }]>(),
    onZoomChange: ignored,
    onAttached: ignored,
    onDetached: ignored,
    query: async () => [],
    get: async () => tab,
    sendMessage: vi.fn(async () => {}),
  };
  const windows = {
    onFocusChanged: event<[number]>(),
    onRemoved: event<[number]>(),
    WINDOW_ID_NONE: -1,
  };
  const getURL = (path: string) => `chrome-extension://abc/${path}`;
  const store = {
    get: async () => ({}),
    set: vi.fn(async (_values: Record<string, unknown>) => {}),
  };
  const open = vi.fn(async (_target: { tabId?: number; windowId?: number }) => {});
  vi.stubGlobal('chrome', {
    runtime: { getURL, onConnect: ignored, onStartup: ignored, onInstalled: ignored },
    storage: { local: { get: store.get, set: async () => {} }, session: store, onChanged: ignored },
    alarms: { onAlarm: ignored },
    commands: { onCommand: ignored },
    sidePanel: { open, setPanelBehavior: async () => {} },
    action: { setTitle: async () => {} },
    tabGroups: { onCreated: ignored, onUpdated: ignored, onRemoved: ignored },
    bookmarks: { onCreated: ignored, onRemoved: ignored, onChanged: ignored, onMoved: ignored },
    tabs,
    windows,
  });
  vi.resetModules();
  const { Engine } = await import('./engine');
  const { OverlayContinuityTracker } = await import('../core/overlay-continuity');
  const schedule = vi.spyOn(Engine.prototype, 'scheduleReconcile').mockImplementation(() => {});
  const activate = vi.spyOn(Engine.prototype, 'onTabActivated').mockResolvedValue();
  const update = vi.spyOn(Engine.prototype, 'onTabUpdated').mockResolvedValue();
  const remove = vi.spyOn(Engine.prototype, 'onTabRemoved').mockResolvedValue();
  const focus = vi.spyOn(OverlayContinuityTracker.prototype, 'onWindowFocusChanged');
  const forget = vi.spyOn(OverlayContinuityTracker.prototype, 'onWindowRemoved');
  vi.stubGlobal('arclineTabSwitcherCommand', undefined);
  await import('./index');
  return {
    tab,
    tabs,
    windows,
    store,
    open,
    getURL,
    schedule,
    activate,
    update,
    remove,
    focus,
    forget,
  };
}

it('ignores switcher tabs and windows until removal, then tracks browsing with reused ids', async () => {
  const { tab, tabs, windows, getURL, schedule, activate, update, remove, focus, forget } =
    await installBackground();
  const exercise = () => {
    tabs.onActivated.fire({ tabId: 42, windowId: 7 });
    tabs.onUpdated.fire(42, { url: tab.url }, tab);
    windows.onFocusChanged.fire(7);
    tabs.onRemoved.fire(42, { windowId: 7, isWindowClosing: true });
    windows.onRemoved.fire(7);
  };
  tabs.onCreated.fire({ ...tab, pendingUrl: getURL('tab-switcher.html?session=test') });
  exercise();
  for (const call of [schedule, activate, update, remove, focus, forget])
    expect(call).not.toHaveBeenCalled();
  tabs.onCreated.fire(tab);
  exercise();
  expect(schedule).toHaveBeenCalledExactlyOnceWith(7);
  expect(activate).toHaveBeenCalledExactlyOnceWith(42, 7);
  expect(update).toHaveBeenCalledExactlyOnceWith(42, tab.url, undefined);
  expect(remove).toHaveBeenCalledExactlyOnceWith(42);
  expect(focus).toHaveBeenCalledExactlyOnceWith(7, -1);
  expect(forget).toHaveBeenCalledExactlyOnceWith(7);
});

it.each([true, false])(
  'retries a restricted page in its window (window succeeds: %s)',
  async (ok) => {
    const { tab, tabs, store, open } = await installBackground();
    const url = 'brave://settings/';
    open.mockRejectedValueOnce(new Error('tab unavailable'));
    if (!ok) open.mockRejectedValueOnce(new Error('window unavailable'));
    tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
    await vi.waitFor(() => expect(open.mock.calls).toEqual([[{ tabId: 42 }], [{ windowId: 7 }]]));
    const mode = 'arcline:sidePanelMode';
    const writes = store.set.mock.calls.flatMap(([entry]) => (entry[mode] ? [entry[mode]] : []));
    expect(writes).toEqual(ok ? ['auto-fallback'] : ['auto-fallback', 'closed']);
  },
);
