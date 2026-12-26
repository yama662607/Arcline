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

async function installBackground(restore?: Promise<Record<string, unknown>>) {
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
    query: vi.fn(async (_options: { windowId?: number }) => []),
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
    get: async (key: unknown) => (key === 'arcline:sidePanelModes' && restore ? restore : {}),
    set: vi.fn(async (_values: Record<string, unknown>) => {}),
  };
  const open = vi.fn(async (_target: { tabId?: number; windowId?: number }) => {});
  const onConnect = event<[chrome.runtime.Port]>();
  const onCommand = event<[string, typeof tab]>();
  const close = vi.fn(async (_target: { windowId: number }) => {});
  const setOptions = vi.fn(async () => {});
  vi.stubGlobal('chrome', {
    runtime: { getURL, onConnect, onStartup: ignored, onInstalled: ignored },
    storage: { local: { get: store.get, set: async () => {} }, session: store, onChanged: ignored },
    alarms: { onAlarm: ignored },
    commands: { onCommand },
    sidePanel: { open, close, setOptions, setPanelBehavior: async () => {} },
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
  const { listenToRuntimeRoutes } = await import('./runtime-routes');
  const deps = vi.mocked(listenToRuntimeRoutes).mock.calls.at(-1)?.[0];
  if (!deps) throw new Error('Runtime routes not installed');
  const connect = (windowId?: number, url = getURL('sidepanel.html')) => {
    const onMessage = event<[unknown]>();
    const onDisconnect = event<[]>();
    const postMessage = vi.fn(() => onDisconnect.fire());
    const port = {
      name: 'arcline:native-sidepanel',
      sender: { url },
      onMessage,
      onDisconnect,
      postMessage,
    };
    onConnect.fire(port as unknown as chrome.runtime.Port);
    const identify = (id: number) =>
      onMessage.fire({ type: 'arcline:native-sidepanel-window', windowId: id });
    if (windowId !== undefined) identify(windowId);
    return { identify, postMessage, disconnect: onDisconnect.fire };
  };
  return {
    connect,
    onCommand,
    deps,
    close,
    setOptions,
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

it('does not let a manual panel block a different window or close it on return', async () => {
  const { tab, tabs, connect, open, setOptions, deps } = await installBackground();
  const manual = connect(8);
  const registering = connect();
  const url = 'brave://settings/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  expect(open).toHaveBeenCalledExactlyOnceWith({ tabId: tab.id });
  const fallback = connect(7);
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  await vi.waitFor(() =>
    expect(fallback.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'arcline:close-sidepanel',
    }),
  );
  expect(manual.postMessage).not.toHaveBeenCalled();
  expect(registering.postMessage).not.toHaveBeenCalled();
  expect(setOptions).not.toHaveBeenCalled();
  expect(deps.nativeSidePanelOpen(8)).toBe(true);
  expect(deps.nativeSidePanelOpen(7)).toBe(false);
  registering.identify(9);
  expect(deps.nativeSidePanelOpen(9)).toBe(true);
});

it('a foreground HTTP tab in another window must not end a pending fallback', async () => {
  const { tab, tabs, connect, deps, setOptions } = await installBackground();
  const url = 'brave://settings/';
  tabs.onUpdated.fire(43, { url }, { ...tab, id: 43, windowId: 8, url });
  const fallback = connect(8);
  tabs.onActivated.fire({ tabId: tab.id, windowId: 7 });
  await new Promise((resolve) => setTimeout(resolve, 65));
  expect(fallback.postMessage).not.toHaveBeenCalled();
  expect(deps.nativeSidePanelOpen(8)).toBe(true);
  expect(setOptions).not.toHaveBeenCalled();
});

it('only closes a matching identified panel and never toggles the global setting', async () => {
  const { tab, onCommand, connect, setOptions, deps } = await installBackground();
  const target = connect(7);
  const pending = connect();
  onCommand.fire('toggle-sidebar', tab);
  await vi.waitFor(() => expect(target.postMessage).toHaveBeenCalledTimes(1));
  expect(pending.postMessage).not.toHaveBeenCalled();
  expect(setOptions).not.toHaveBeenCalled();
  expect(deps.nativeSidePanelOpen(7)).toBe(false);
});

it('only accepts the standalone panel and fixes its identity until disconnect', async () => {
  const { getURL, connect, deps } = await installBackground();
  connect(7, getURL('sidepanel.html?mode=overlay'));
  connect(8, 'https://test.invalid/');
  const valid = connect(9);
  valid.identify(10);
  expect([7, 8, 9, 10].map((id) => deps.nativeSidePanelOpen(id))).toEqual([
    false,
    false,
    true,
    false,
  ]);
  valid.disconnect();
  expect(deps.nativeSidePanelOpen(9)).toBe(false);
});

it('routes panel actions by sending tab or explicit window without targeting other ports', async () => {
  const { connect, deps, getURL, tab } = await installBackground();
  const { createRuntimeRoutes } =
    await vi.importActual<typeof import('./runtime-routes')>('./runtime-routes');
  const routes = createRuntimeRoutes(deps);
  const close = routes.arclineCloseNativeSidePanel;
  const command = routes.arclineCommand;
  if (!close || !command) throw new Error('missing panel action');
  const first = connect(7);
  const other = connect(8);
  const sender = { url: getURL('sidepanel.html'), tab: tab as chrome.tabs.Tab };
  await close.handle({ windowId: 8 }, sender);
  expect(first.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'arcline:close-sidepanel' });
  expect(other.postMessage).not.toHaveBeenCalled();
  await command.handle({ type: 'closeNativeSidePanel', windowId: 8 }, { url: sender.url });
  expect(other.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'arcline:close-sidepanel' });
  expect(close.validate({ windowId: -1 })).toBe(false);
  expect(close.validate({ windowId: 7.5 })).toBe(false);
  expect(close.validate({ windowId: '7' })).toBe(false);
});

it('waits for a requested panel that connects just after returning to a web tab', async () => {
  const { tabs, tab, connect, close, deps, setOptions } = await installBackground();
  const url = 'chrome://version/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  tabs.onActivated.fire({ tabId: tab.id, windowId: tab.windowId });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const other = connect(8);
  const late = connect(7);
  await vi.waitFor(() => expect(late.postMessage).toHaveBeenCalledOnce(), { timeout: 650 });
  expect(other.postMessage).not.toHaveBeenCalled();
  expect(deps.nativeSidePanelOpen(7)).toBe(false);
  expect(deps.nativeSidePanelOpen(8)).toBe(true);
  expect(close).not.toHaveBeenCalledWith({ windowId: 8 });
  expect(setOptions).not.toHaveBeenCalled();
});

it('does not attempt a native fallback for a temporary blank tab', async () => {
  const { tabs, tab, open } = await installBackground();
  tab.url = 'about:blank';
  tabs.onActivated.fire({ tabId: tab.id, windowId: tab.windowId });
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  await Promise.resolve();
  expect(open).not.toHaveBeenCalled();
});

it('returns from a fallback to a plain Command Bar without covering the new tab', async () => {
  const { tabs, tab, connect, getURL, deps } = await installBackground();
  const url = 'chrome://version/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  const fallback = connect(7);
  const commandBar = getURL('empty-space.html?commandBar=1');
  tabs.onUpdated.fire(tab.id, { url: commandBar }, { ...tab, url: commandBar });
  await vi.waitFor(() => expect(fallback.postMessage).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 65));
  expect(deps.overlayContinuity.isOpen(7)).toBe(false);
  expect(tabs.sendMessage).not.toHaveBeenCalledWith(tab.id, { arclineOverlay: 'open' });
});

it('limits the browser close fallback to the requested window even if a port will not close', async () => {
  const { connect, close, deps, setOptions } = await installBackground();
  const stalled = connect(7);
  stalled.postMessage.mockImplementation(() => {});
  const manual = connect(8);
  await deps.closeNativeSidePanel(7);
  expect(close).toHaveBeenCalledExactlyOnceWith({ windowId: 7 });
  expect(deps.nativeSidePanelOpen(7)).toBe(false);
  expect(deps.nativeSidePanelOpen(8)).toBe(true);
  expect(manual.postMessage).not.toHaveBeenCalled();
  expect(setOptions).not.toHaveBeenCalled();
});

it('keeps the late panel if the user returns to a restricted page before it connects', async () => {
  const { tab, tabs, connect, deps } = await installBackground();
  const url = 'chrome://version/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  const late = connect(7);
  await new Promise((resolve) => setTimeout(resolve, 210));
  expect(late.postMessage).not.toHaveBeenCalled();
  expect(deps.nativeSidePanelOpen(7)).toBe(true);
  expect(tabs.sendMessage).not.toHaveBeenCalledWith(tab.id, { arclineOverlay: 'open' });
});

it('does not reopen the overlay in a tab that moved before the delayed notification', async () => {
  const { tab, tabs, connect } = await installBackground();
  const url = 'chrome://version/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  const panel = connect(tab.windowId);
  tabs.onUpdated.fire(tab.id, { url: tab.url }, { ...tab });
  tab.windowId = 9;
  await new Promise((resolve) => setTimeout(resolve, 210));
  expect(panel.postMessage).toHaveBeenCalledOnce();
  expect(tabs.sendMessage).not.toHaveBeenCalledWith(tab.id, { arclineOverlay: 'open' });
});

it.each(['activation', 'navigation'])(
  'replays an HTTP %s that beat the saved fallback modes',
  async (event) => {
    let resolve!: (value: Record<string, unknown>) => void;
    const saved = new Promise<Record<string, unknown>>((send) => {
      resolve = send;
    });
    const { tabs, tab, connect } = await installBackground(saved);
    const returning = connect(7);
    const manual = connect(8);
    if (event === 'activation') tabs.onActivated.fire({ tabId: tab.id, windowId: tab.windowId });
    else tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
    await Promise.resolve();
    resolve({ 'arcline:sidePanelModes': { 7: 'auto-fallback', 8: 'docked' } });
    await vi.waitFor(() => expect(returning.postMessage).toHaveBeenCalledOnce(), { timeout: 500 });
    expect(manual.postMessage).not.toHaveBeenCalled();
  },
);

it('does not treat a later manual panel as a rejected overlay request', async () => {
  const { tabs, tab, connect, deps, getURL } = await installBackground();
  const { createRuntimeRoutes } =
    await vi.importActual<typeof import('./runtime-routes')>('./runtime-routes');
  const routes = createRuntimeRoutes(deps);
  const sender = { url: getURL('sidepanel.html?mode=overlay'), tab: tab as chrome.tabs.Tab };
  const request = (await routes.arclineSetSidePanelMode?.handle('auto-fallback', sender)) as {
    requestId?: string;
  };
  expect(request.requestId).toEqual(expect.any(String));
  const failed = routes.arclineSidePanelOpenFailed;
  if (!failed) throw new Error('missing open failure route');
  await failed.handle(request.requestId, sender);
  const manual = connect(7);
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(manual.postMessage).not.toHaveBeenCalled();
});

it.each(['return', 'leave', 'move', 'explicit close'])(
  'checks the current restricted tab after an already sent close delivers late (%s)',
  async (action) => {
    const { tab, tabs, connect, open, deps, close } = await installBackground();
    const web = tab.url;
    const navigate = (url: string) => {
      tab.url = url;
      tabs.onUpdated.fire(tab.id, { url }, tab);
    };
    navigate('chrome://version/');
    const panel = connect(7);
    panel.postMessage.mockImplementation(() => {});
    navigate(web);
    await vi.waitFor(() => expect(panel.postMessage).toHaveBeenCalledOnce());
    navigate('brave://settings/');
    expect(open).toHaveBeenCalledTimes(1);
    if (action === 'leave') navigate(web);
    if (action === 'move') tab.windowId = 8;
    if (action === 'explicit close') void deps.closeNativeSidePanel(7);
    panel.disconnect();
    if (action === 'return') {
      await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2), { timeout: 500 });
      expect(open).toHaveBeenLastCalledWith({ tabId: tab.id });
      const next = connect(7);
      expect(deps.nativeSidePanelOpen(7)).toBe(true);
      expect(next.postMessage).not.toHaveBeenCalled();
    } else {
      await new Promise((resolve) => setTimeout(resolve, 85));
      expect(open).toHaveBeenCalledTimes(1);
    }
    expect(close).not.toHaveBeenCalled();
  },
);

it('keeps an explicit close when it overlaps a reversible handoff', async () => {
  const { tabs, tab, connect, deps } = await installBackground();
  const url = 'chrome://version/';
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  const closing = deps.closeNativeSidePanel(tab.windowId);
  tabs.onUpdated.fire(tab.id, { url }, { ...tab, url });
  const panel = connect(tab.windowId);
  await closing;
  expect(panel.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'arcline:close-sidepanel' });
  expect(deps.nativeSidePanelOpen(tab.windowId)).toBe(false);
});

it.each([true, false])(
  'stops a handoff on open failure before a late connection (manual: %s)',
  async (manual) => {
    const { tabs, tab, connect, deps, close } = await installBackground();
    const id = deps.setNativeSidePanelMode(tab.windowId, 'auto-fallback');
    tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
    deps.nativeSidePanelOpenFailed(tab.windowId, id);
    const later = manual ? connect(tab.windowId) : undefined;
    await new Promise((resolve) => setTimeout(resolve, 90));
    if (later) expect(later.postMessage).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    expect(deps.nativeSidePanelOpen(tab.windowId)).toBe(manual);
  },
);

it('does not force-close a usable panel after returning to the restricted tab', async () => {
  const { tab, tabs, connect, open, close, deps } = await installBackground();
  const restricted = { ...tab, url: 'chrome://version/' };
  tabs.onUpdated.fire(tab.id, { url: restricted.url }, restricted);
  const panel = connect(7);
  panel.postMessage.mockImplementation(() => {});
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  await vi.waitFor(() => expect(panel.postMessage).toHaveBeenCalledOnce());
  tab.url = restricted.url;
  tabs.onUpdated.fire(tab.id, { url: tab.url }, tab);
  await new Promise((resolve) => setTimeout(resolve, 450));
  expect(close).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(1);
  expect(deps.nativeSidePanelOpen(7)).toBe(true);
});
