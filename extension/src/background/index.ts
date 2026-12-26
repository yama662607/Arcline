import { createSwitcherWindows } from './switcher-windows';
import type { BrowserCommand, SpaceOrPinCommand } from '../core/browser-commands';
import { debugFallback, debugWarn, initDebugLogging } from '../shared/debug-log';
import { isOverlayCapableUrl, OverlayContinuityTracker } from '../core/overlay-continuity';
import { completeSettings } from '../core/settings';
import {
  HOTKEY_SWITCHER_LIMIT,
  mergeMru,
  recordMruTab,
  removeMruTab,
  seedMruFromTabs,
} from '../core/tab-switcher';
import type { CommandBarOpenMode, Settings } from '../core/types';
import {
  createCommandBarTabController,
  isNativeNewTabUrl,
  isReturnableContentUrl,
} from './command-bar-tabs';
import { Engine } from './engine';
import { startNativeBridge } from './native-bridge';
import { ensureRoot } from '../shared/root';
import { buildTabSwitcherList, listenToRuntimeRoutes } from './runtime-routes';
import { syncShortcutsToBookmarks } from './shortcut-sync';
import { SPACE_META_SYNC_PREFIX, STORAGE_KEYS, stampTabActivity, storage } from '../shared/storage';
import { createTabSwitcherHost } from './tab-switcher-host';
import { createTabPreviews } from './tab-previews';
import { needsUpdateNotice, UPDATE_NOTICE_KEY } from '../core/update-notice';

initDebugLogging();

const AUTO_ARCHIVE_ALARM = 'arcline:auto-archive';
const ONBOARDING_SEEN_KEY = 'arcline:onboardingSeen';
const engine = new Engine();
startNativeBridge(engine);
const lastActiveTabByWindow = new Map<number, number>();
const mruTabIdsByWindow = new Map<number, number[]>();
const overlayContinuity = new OverlayContinuityTracker();
const nativeSidePanelPorts = new Set<chrome.runtime.Port>();
const nativeSidePanelWindowByPort = new Map<chrome.runtime.Port, number>();
let nativeSidePanelConnections = 0;
let nativeSidePanelMode: 'closed' | 'docked' | 'auto-fallback' = 'closed';
let autoFallbackRequestedUntil = 0;
let cachedCommandBarOpenMode: CommandBarOpenMode = 'popup';
let cachedSidebarDocked = false;
const commandBarTabs = createCommandBarTabController({
  getOpenMode: () => cachedCommandBarOpenMode,
  setOpenMode: (mode) => {
    cachedCommandBarOpenMode = mode;
  },
  getLastActiveTabId: (windowId) => lastActiveTabByWindow.get(windowId),
  getSettings: () => storage.getSettings(),
});

const SIDE_PANEL_MODE_KEY = 'arcline:sidePanelMode';

function setNativeSidePanelMode(mode: 'closed' | 'docked' | 'auto-fallback'): void {
  nativeSidePanelMode = mode;
  chrome.storage.session
    ?.set?.({ [SIDE_PANEL_MODE_KEY]: mode })
    .catch(debugWarn('index: storage.session'));
}

void chrome.storage.session
  ?.get?.(SIDE_PANEL_MODE_KEY)
  .then((res) => {
    const saved = res?.[SIDE_PANEL_MODE_KEY];
    if (saved === 'docked' || saved === 'auto-fallback' || saved === 'closed') {
      if (nativeSidePanelMode === 'closed') nativeSidePanelMode = saved;
    }
  })
  .catch(debugWarn('index: restore side panel mode'));

function isNativeSidePanelOpenForWindow(windowId?: number): boolean {
  if (nativeSidePanelPorts.size === 0) return false;
  if (windowId === undefined) return true;
  for (const winId of nativeSidePanelWindowByPort.values()) {
    if (winId === windowId) return true;
  }
  return false;
}

function broadcastNativeSidePanelState(open: boolean, windowId?: number): void {
  chrome.tabs
    .query(windowId !== undefined ? { windowId } : {})
    .then((allTabs) => {
      for (const t of allTabs) {
        if (t.id !== undefined) {
          chrome.tabs
            .sendMessage(t.id, { arclineNativeSidePanel: open })
            .catch(debugWarn('index: tabs.sendMessage'));
        }
      }
    })
    .catch(debugWarn('index: broadcast side panel state'));
}

// Hydrate cached commandBarOpenMode and active content tabs eagerly on Service Worker start
// for 0-await Cmd+T popup interception
void storage
  .getSettings()
  .then((s) => {
    cachedCommandBarOpenMode = s.commandBarOpenMode;
    cachedSidebarDocked = s.sidebarDocked;
  })
  .catch(debugWarn('index: hydrate command bar mode'));

// MV3 Service Workers are terminated after ~30s idle, wiping the in-memory MRU / return-target maps.
// Rebuild them from `tab.lastAccessed` so the Tab Switcher order and the Cmd+T → Esc return tab survive.
const tabStateHydrated: Promise<void> = chrome.tabs
  .query({})
  .then((allTabs) => {
    for (const [windowId, seeded] of seedMruFromTabs(allTabs)) {
      mruTabIdsByWindow.set(windowId, mergeMru(mruTabIdsByWindow.get(windowId) ?? [], seeded));
    }
    commandBarTabs.seedContentTabs(allTabs);
  })
  .catch(debugWarn('index: seed MRU from tabs'));

const tabSwitcherHost = createTabSwitcherHost({
  buildList: (windowId, direction) =>
    buildTabSwitcherList(
      {
        tabStateHydrated,
        mruForWindow: (id) => mruTabIdsByWindow.get(id) ?? [],
      },
      windowId,
      direction,
      HOTKEY_SWITCHER_LIMIT,
    ),
  // The last session's end, for the Service Worker console and the real-key runner.
  onEnded: (summary) => {
    (globalThis as { arclineTabSwitcherLast?: unknown }).arclineTabSwitcherLast = summary;
  },
  // The freshest picture of the tab about to be left, taken before the list covers it.
  beforeShow: (origin) => tabPreviews.captureAtHotkey(origin.windowId),
  closeTab: (windowId, tabId) =>
    engine.run({ type: 'closeTab', windowId, tabId }).then(() => undefined),
});
const tabPreviews = createTabPreviews({
  isSwitcherOpen: tabSwitcherHost.isOpen,
  isEnabled: () => storage.getSettings().then((s) => s.switcherPreviews),
});

function onSwitcherCommand(direction: 1 | -1, tab: chrome.tabs.Tab | undefined): void {
  tabSwitcherHost.onCommand(direction, tab);
}

// The hotkey's own entry point, for E2E: Playwright cannot press extension shortcuts. Only code
// running in this Service Worker (DevTools, CDP) can call it; pages and content scripts cannot.
(globalThis as { arclineTabSwitcherCommand?: unknown }).arclineTabSwitcherCommand = (
  direction: 1 | -1,
) => onSwitcherCommand(direction, undefined);

function notifyOverlayOpen(tabId: number): void {
  chrome.tabs
    .sendMessage(tabId, { arclineOverlay: 'open' })
    .catch(debugWarn('index: tabs.sendMessage'));
  setTimeout(() => {
    chrome.tabs
      .sendMessage(tabId, { arclineOverlay: 'open' })
      .catch(debugWarn('index: tabs.sendMessage'));
  }, 110);
}

async function closeNativeSidePanel(windowId?: number): Promise<void> {
  try {
    // Ask matching side panel documents to window.close(). Brave then slides the whole panel
    // shut, the same motion as opening it. Do not translate the page away first: the
    // document background is transparent, so that flash shows the panel's white chrome.
    const targets = [...nativeSidePanelPorts].filter((port) => {
      if (windowId === undefined) return true;
      const portWindowId = nativeSidePanelWindowByPort.get(port);
      return portWindowId === undefined || portWindowId === windowId;
    });
    if (targets.length > 0) {
      for (const port of targets) {
        try {
          port.postMessage({ type: 'arcline:close-sidepanel' });
        } catch {
          // Ignore an already disconnected port.
        }
      }
      const deadline = Date.now() + 360;
      while (targets.some((p) => nativeSidePanelPorts.has(p)) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
    }
    const remainingOtherWindow =
      windowId !== undefined &&
      [...nativeSidePanelPorts].some((p) => {
        const portWindowId = nativeSidePanelWindowByPort.get(p);
        return portWindowId !== undefined && portWindowId !== windowId;
      });
    // chrome.sidePanel.setOptions is global, so skip it when another window still holds a panel.
    if (
      !remainingOtherWindow &&
      (nativeSidePanelPorts.size > 0 ||
        nativeSidePanelConnections > 0 ||
        nativeSidePanelMode !== 'closed')
    ) {
      await chrome.sidePanel.setOptions({ enabled: false });
      await new Promise((r) => setTimeout(r, 35));
      await chrome.sidePanel.setOptions({ path: 'sidepanel.html', enabled: true });
      nativeSidePanelPorts.clear();
      nativeSidePanelWindowByPort.clear();
      nativeSidePanelConnections = 0;
      setNativeSidePanelMode('closed');
      broadcastNativeSidePanelState(false);
    } else if (windowId !== undefined) {
      broadcastNativeSidePanelState(false, windowId);
    }
  } catch (err) {
    console.warn('[Arcline] closeNativeSidePanel failed', err);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (tabSwitcherHost.onConnect(port)) return;
  if (port.name !== 'arcline:native-sidepanel') return;
  nativeSidePanelPorts.add(port);
  nativeSidePanelConnections = nativeSidePanelPorts.size;
  if (nativeSidePanelMode === 'closed') {
    setNativeSidePanelMode(Date.now() < autoFallbackRequestedUntil ? 'auto-fallback' : 'docked');
  }
  port.onMessage.addListener((msg: unknown) => {
    const data = msg as { type?: string; windowId?: number } | undefined;
    if (data?.type !== 'arcline:native-sidepanel-window' || typeof data.windowId !== 'number') {
      return;
    }
    nativeSidePanelWindowByPort.set(port, data.windowId);
    broadcastNativeSidePanelState(true, data.windowId);
  });
  port.onDisconnect.addListener(() => {
    const portWindowId = nativeSidePanelWindowByPort.get(port);
    nativeSidePanelWindowByPort.delete(port);
    nativeSidePanelPorts.delete(port);
    nativeSidePanelConnections = nativeSidePanelPorts.size;
    if (nativeSidePanelConnections === 0) {
      setNativeSidePanelMode('closed');
      broadcastNativeSidePanelState(false);
    } else if (portWindowId !== undefined && !isNativeSidePanelOpenForWindow(portWindowId)) {
      broadcastNativeSidePanelState(false, portWindowId);
    }
  });
});

function updateActionHintForTab(tabId: number, url?: string): void {
  const capable = isOverlayCapableUrl(url);
  chrome.action
    .setTitle({
      tabId,
      title: capable
        ? 'Open Arcline in the browser’s Side Panel'
        : 'Arcline — Press ⌃G (Alt+Shift+B) or click to open Side Panel on internal pages',
    })
    .catch(debugWarn('index: action.setTitle'));
}

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.warn('[Arcline] setPanelBehavior failed', err));

async function bootstrap(recover: boolean): Promise<void> {
  await ensureRoot();
  await engine.reconcileAll({ recover });
  const tabs = await chrome.tabs.query({});
  const tabIds = tabs.map((t) => t.id).filter((id): id is number => id !== undefined);
  await engine.enqueue(() => stampTabActivity(tabIds));
  await chrome.alarms.create(AUTO_ARCHIVE_ALARM, { periodInMinutes: 30 });
  const settings = await storage.getSettings();
  cachedCommandBarOpenMode = settings.commandBarOpenMode;
  await Promise.all([syncShortcutsToBookmarks(settings), storage.migrateSpaceMetaToSync()]);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') {
    const smKeys = Object.keys(changes).filter((k) => k.startsWith(SPACE_META_SYNC_PREFIX));
    if (smKeys.length === 0) return;
    // Read-modify-write of spaceMeta: serialize with Engine writes to avoid lost updates.
    void engine
      .enqueue(async () => {
        const res = await chrome.storage.local.get(STORAGE_KEYS.spaceMeta);
        const current = {
          ...((res[STORAGE_KEYS.spaceMeta] as Record<string, unknown> | undefined) ?? {}),
        };
        for (const key of smKeys) {
          const name = key.slice(SPACE_META_SYNC_PREFIX.length);
          if (!name) continue;
          const nextVal = changes[key]?.newValue;
          if (nextVal && typeof nextVal === 'object') current[name] = nextVal;
          else delete current[name];
        }
        await chrome.storage.local.set({ [STORAGE_KEYS.spaceMeta]: current });
      })
      .catch(debugWarn('index: mirror spaceMeta from sync'));
    return;
  }
  if (area !== 'local' || !(STORAGE_KEYS.settings in changes)) return;
  const next = completeSettings(changes[STORAGE_KEYS.settings]?.newValue as Partial<Settings>);
  cachedCommandBarOpenMode = next.commandBarOpenMode;
  // The hover sidebar was closed when docking; do not bring it back on the next page.
  if (next.sidebarDocked !== cachedSidebarDocked) overlayContinuity.clear();
  cachedSidebarDocked = next.sidebarDocked;
  if (!next.switcherPreviews) tabPreviews.clear();
  void syncShortcutsToBookmarks(next);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  if (needsUpdateNotice(details.reason, details.previousVersion)) {
    await chrome.storage.local
      .set({ [UPDATE_NOTICE_KEY]: true })
      .catch(debugWarn('index: update notice'));
  }
  await bootstrap(true);
  if (details.reason === 'install') {
    try {
      const stored = await chrome.storage.local.get(ONBOARDING_SEEN_KEY);
      if (!stored[ONBOARDING_SEEN_KEY]) {
        await chrome.storage.local.set({ [ONBOARDING_SEEN_KEY]: true });
        const url = chrome.runtime.getURL('onboarding.html');
        const existing = await chrome.tabs
          .query({ url })
          .catch(debugFallback('index: tabs.query onboarding', [] as chrome.tabs.Tab[]));
        if (existing.length === 0) {
          await chrome.tabs.create({ url, active: true });
        }
      }
    } catch (err) {
      console.warn('[Arcline] onboarding open failed', err);
    }
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await bootstrap(true);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTO_ARCHIVE_ALARM) {
    engine
      .run({ type: 'runAutoArchive' })
      .catch((err) => console.warn('[Arcline] auto-archive', err));
  }
});

async function runOpenCommandBar(tab?: chrome.tabs.Tab): Promise<void> {
  const commandUrl = chrome.runtime.getURL('empty-space.html?commandBar=1');
  try {
    const [settings, normalWin] = await Promise.all([
      storage.getSettings().catch(debugWarn('index: storage.getSettings')),
      chrome.windows
        .getLastFocused({ windowTypes: ['normal'], populate: true })
        .catch(debugWarn('index: windows.getLastFocused')),
    ]);
    const openMode = settings?.commandBarOpenMode ?? cachedCommandBarOpenMode;
    cachedCommandBarOpenMode = openMode;
    const activeTab =
      tab?.id !== undefined && tab.windowId !== undefined
        ? tab
        : normalWin?.tabs?.find((t) => t.active);
    const targetWinId = activeTab?.windowId ?? normalWin?.id;
    if (targetWinId !== undefined) {
      await chrome.windows
        .update(targetWinId, { focused: true })
        .catch(debugWarn('index: windows.update'));
      const activeUrl = activeTab?.url ?? activeTab?.pendingUrl;
      if (
        openMode === 'popup' &&
        activeTab?.id !== undefined &&
        (isOverlayCapableUrl(activeUrl) || activeUrl?.includes('/empty-space.html'))
      ) {
        try {
          await chrome.tabs.sendMessage(activeTab.id, { arclineCommandBar: 'toggle' });
          return;
        } catch {
          // Content script not ready (e.g. tab opened before extension reload); fall back to Command Bar tab
        }
      }
      overlayContinuity.setWindowOpen(targetWinId, false);
      if (activeTab?.id !== undefined && activeUrl?.includes('/empty-space.html')) {
        await chrome.tabs.update(activeTab.id, { url: commandUrl, active: true });
      } else {
        await chrome.tabs.create({ windowId: targetWinId, url: commandUrl, active: true });
      }
      return;
    }
    await chrome.windows.create({
      url: `${commandUrl}&popup=1`,
      type: 'popup',
      width: 760,
      height: 580,
      focused: true,
    });
  } catch (err) {
    console.warn('[Arcline] open-command-bar failed', err);
  }
}

async function runSpaceOrPinCommand(
  command: SpaceOrPinCommand,
  tab?: chrome.tabs.Tab,
): Promise<void> {
  const activeTab = tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  const windowId = activeTab?.windowId;
  if (windowId === undefined) return;
  if (command === 'next-space') {
    overlayContinuity.setWindowOpen(windowId, true);
    await engine.run({ type: 'shiftSpace', windowId, offset: 1, keepOverlayOpen: true });
    return;
  }
  if (command === 'previous-space') {
    overlayContinuity.setWindowOpen(windowId, true);
    await engine.run({ type: 'shiftSpace', windowId, offset: -1, keepOverlayOpen: true });
    return;
  }
  if (command === 'toggle-pin' && activeTab?.id !== undefined) {
    await engine.run({ type: 'togglePin', windowId, tabId: activeTab.id });
  }
}

async function setSidebarDocked(next: boolean | 'toggle'): Promise<void> {
  const settings = await storage.getSettings();
  const sidebarDocked = next === 'toggle' ? !settings.sidebarDocked : next;
  if (sidebarDocked !== settings.sidebarDocked) {
    await storage.setSettings({ ...settings, sidebarDocked });
  }
}

/** Must reach `sidePanel.open()` synchronously: Chrome only allows it within the key press's turn. */
function toggleSidebar(tab: chrome.tabs.Tab): void {
  const { windowId } = tab;
  const inPage = isOverlayCapableUrl(tab.url ?? tab.pendingUrl);

  // 1. The browser's Side Panel is open in this window -> close it. On a page Arcline cannot draw in
  //    it stands in for the docked sidebar, so the setting goes off too.
  if (isNativeSidePanelOpenForWindow(windowId)) {
    void closeNativeSidePanel(windowId);
    if (!inPage) void setSidebarDocked(false);
    return;
  }

  // 2. A page Arcline can draw in: dock beside it, or undock.
  if (inPage) {
    void setSidebarDocked('toggle');
    return;
  }

  // 3. Any other page (brave://, the Web Store): the Side Panel stands in until the next ordinary
  //    page docks the sidebar itself.
  void setSidebarDocked(true);
  setNativeSidePanelMode('auto-fallback');
  overlayContinuity.setWindowOpen(windowId, false);
  chrome.sidePanel
    .open({ windowId })
    .then(() => broadcastNativeSidePanelState(true, windowId))
    .catch((err: unknown) => {
      setNativeSidePanelMode('closed');
      console.warn('[Arcline] sidePanel.open failed', err);
    });
}

// NOTE: Do NOT mark this listener `async` before calling `chrome.sidePanel.open()` —
// Chrome requires `sidePanel.open()` to be invoked synchronously within the user gesture turn.
chrome.commands.onCommand.addListener((name, tab) => {
  const command = name as BrowserCommand;
  if (command === 'open-tab-switcher' || command === 'open-tab-switcher-back') {
    // Synchronous: the switcher session is claimed in this turn, so quick presses step it.
    onSwitcherCommand(command === 'open-tab-switcher' ? 1 : -1, tab);
    return;
  }
  if (command === 'toggle-sidebar') {
    if (tab) {
      toggleSidebar(tab);
      return;
    }
    chrome.tabs
      .query({ active: true, lastFocusedWindow: true })
      .then(([active]) => {
        if (active) toggleSidebar(active);
      })
      .catch(debugWarn('index: toggle sidebar'));
    return;
  }

  if (command === 'open-command-bar') {
    void runOpenCommandBar(tab);
    return;
  }

  if (command === 'next-space' || command === 'previous-space' || command === 'toggle-pin') {
    void runSpaceOrPinCommand(command, tab);
  }
});

const switcherWindows = createSwitcherWindows();

chrome.tabs.onCreated.addListener((tab) => {
  if (switcherWindows.trackCreated(tab)) return;
  if (commandBarTabs.consumeNativeNewTab(tab)) return;
  const initialUrl = tab.pendingUrl ?? tab.url;
  if (tab.id !== undefined) {
    const createdId = tab.id;
    engine.enqueue(() => stampTabActivity([createdId])).catch(debugWarn('index: stampTabActivity'));
    updateActionHintForTab(tab.id, initialUrl);
  }
  engine.scheduleReconcile(tab.windowId);
});

function openNativeFallback(tabId: number, windowId: number) {
  setNativeSidePanelMode('auto-fallback');
  chrome.sidePanel.open({ tabId }).catch((err: unknown) => {
    debugWarn('index: sidePanel.open tab')(err);
    chrome.sidePanel.open({ windowId }).catch((fallbackErr: unknown) => {
      debugWarn('index: sidePanel.open window')(fallbackErr);
      if (nativeSidePanelConnections === 0 && Date.now() >= autoFallbackRequestedUntil) {
        setNativeSidePanelMode('closed');
      }
    });
  });
}

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (switcherWindows.hasTab(tabId) || commandBarTabs.isTransient(tabId)) return;
  mruTabIdsByWindow.set(windowId, recordMruTab(mruTabIdsByWindow.get(windowId) ?? [], tabId));
  const prevTabId = lastActiveTabByWindow.get(windowId);
  lastActiveTabByWindow.set(windowId, tabId);
  if (prevTabId !== undefined && prevTabId !== tabId) {
    chrome.tabs
      .sendMessage(prevTabId, { arclineOverlay: 'tab-hidden' })
      .catch(debugWarn('index: tabs.sendMessage'));
  } else if (prevTabId === undefined) {
    // Service Worker may have cold-started after sleeping; broadcast tab-hidden to any non-active tabs in the window
    chrome.tabs
      .query({ windowId })
      .then((windowTabs) => {
        for (const t of windowTabs) {
          if (t.id !== undefined && t.id !== tabId) {
            chrome.tabs
              .sendMessage(t.id, { arclineOverlay: 'tab-hidden' })
              .catch(debugWarn('index: tabs.sendMessage'));
          }
        }
      })
      .catch(debugWarn('index: broadcast tab-hidden'));
  }
  chrome.tabs
    .get(tabId)
    .then((t) => {
      const url = t.url ?? t.pendingUrl;
      if (isReturnableContentUrl(url)) {
        commandBarTabs.noteContentTab(windowId, tabId, url);
      }
      updateActionHintForTab(tabId, url);
      const isAutoFallback = nativeSidePanelMode === 'auto-fallback';
      const { shouldOpenOverlay, shouldCloseNativeSidePanel } = overlayContinuity.onTabActivated(
        windowId,
        url,
        isAutoFallback,
      );
      // Only auto-close the native Side Panel if it was opened as a temporary auto-fallback for a
      // restricted page — when the user docked it with the toggle shortcut / Dock button, keep it open!
      if (shouldCloseNativeSidePanel && nativeSidePanelMode === 'auto-fallback') {
        autoFallbackRequestedUntil = 0;
        void closeNativeSidePanel().then(() => {
          if (shouldOpenOverlay) {
            setTimeout(() => notifyOverlayOpen(tabId), 40);
          }
        });
        return;
      }
      // Best-effort auto-dock when switching to a restricted non-HTTP page (e.g. brave://, chrome://)
      if (
        url &&
        !isOverlayCapableUrl(url) &&
        !isNativeNewTabUrl(url) &&
        nativeSidePanelConnections === 0 &&
        Date.now() >= autoFallbackRequestedUntil
      ) {
        openNativeFallback(tabId, windowId);
      }
      if (shouldOpenOverlay && nativeSidePanelConnections === 0) {
        notifyOverlayOpen(tabId);
      }
    })
    .catch(debugWarn('index: onActivated overlay continuity'));
  engine.onTabActivated(tabId, windowId).catch((err) => console.warn('[Arcline] onActivated', err));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (switcherWindows.hasTab(tabId)) return;
  if (changeInfo.url) {
    if (tab.active && isReturnableContentUrl(changeInfo.url)) {
      commandBarTabs.noteContentTab(tab.windowId, tabId, changeInfo.url);
    }
    updateActionHintForTab(tabId, changeInfo.url);
    if (
      tab.active &&
      !isOverlayCapableUrl(changeInfo.url) &&
      !isNativeNewTabUrl(changeInfo.url) &&
      nativeSidePanelConnections === 0 &&
      Date.now() >= autoFallbackRequestedUntil
    ) {
      openNativeFallback(tabId, tab.windowId);
    } else if (
      tab.active &&
      isOverlayCapableUrl(changeInfo.url) &&
      nativeSidePanelConnections > 0 &&
      nativeSidePanelMode === 'auto-fallback'
    ) {
      void closeNativeSidePanel().then(() => {
        overlayContinuity.setWindowOpen(tab.windowId, true);
        setTimeout(() => notifyOverlayOpen(tabId), 40);
      });
    }
    engine
      .onTabUpdated(tabId, changeInfo.url, tab.incognito)
      .catch(debugWarn('index: onTabUpdated'));
  }
  if (changeInfo.pinned !== undefined || changeInfo.groupId !== undefined) {
    engine.scheduleReconcile(tab.windowId);
  }
});

// Keep overlay UI zoom-invariant when the user zooms a webpage with Cmd+/Cmd-/Cmd0
chrome.tabs.onZoomChange.addListener(({ tabId, newZoomFactor }) => {
  chrome.tabs
    .sendMessage(tabId, { arclineZoom: newZoomFactor })
    .catch(debugWarn('index: tabs.sendMessage'));
});

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  if (switcherWindows.removeTab(tabId)) return;
  commandBarTabs.forgetTab(removeInfo.windowId, tabId);
  const mru = mruTabIdsByWindow.get(removeInfo.windowId);
  if (mru) mruTabIdsByWindow.set(removeInfo.windowId, removeMruTab(mru, tabId));
  engine.onTabRemoved(tabId).catch(debugWarn('index: onTabRemoved'));
  if (!removeInfo.isWindowClosing) {
    engine.scheduleReconcile(removeInfo.windowId);
  }
});

chrome.tabs.onAttached.addListener((_tabId, attachInfo) => {
  engine.scheduleReconcile(attachInfo.newWindowId);
});

chrome.tabs.onDetached.addListener((_tabId, detachInfo) => {
  engine.scheduleReconcile(detachInfo.oldWindowId);
});

chrome.windows.onFocusChanged.addListener((focusedWindowId) => {
  if (switcherWindows.hasWindow(focusedWindowId)) return;
  overlayContinuity.onWindowFocusChanged(focusedWindowId, chrome.windows.WINDOW_ID_NONE);
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (switcherWindows.removeWindow(windowId)) return;
  lastActiveTabByWindow.delete(windowId);
  commandBarTabs.forgetWindow(windowId);
  mruTabIdsByWindow.delete(windowId);
  overlayContinuity.onWindowRemoved(windowId);
});

chrome.tabGroups.onCreated.addListener((group) => {
  engine.scheduleReconcile(group.windowId);
});

chrome.tabGroups.onUpdated.addListener((group) => {
  engine.scheduleReconcile(group.windowId);
});

chrome.tabGroups.onRemoved.addListener((group) => {
  engine.scheduleReconcile(group.windowId);
});

chrome.bookmarks.onCreated.addListener(() => engine.scheduleReconcileAll());
chrome.bookmarks.onRemoved.addListener(() => engine.scheduleReconcileAll());
chrome.bookmarks.onChanged.addListener(() => engine.scheduleReconcileAll());
chrome.bookmarks.onMoved.addListener(() => engine.scheduleReconcileAll());

listenToRuntimeRoutes({
  engine,
  overlayContinuity,
  tabStateHydrated,
  mruForWindow: (windowId) => mruTabIdsByWindow.get(windowId) ?? [],
  nativeSidePanelOpen: (windowId?: number) => isNativeSidePanelOpenForWindow(windowId),
  setNativeSidePanelMode,
  closeNativeSidePanel,
  notifyOverlayOpen,
  runOpenCommandBar,
  runSpaceOrPinCommand,
  armAutoFallback: (mode) => {
    autoFallbackRequestedUntil = mode === 'auto-fallback' ? Date.now() + 2500 : 0;
  },
  tabSwitcher: tabSwitcherHost,
});
