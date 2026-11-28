import { debugWarn, initDebugLogging } from '../core/debug-log';
import { routeNewTabCommandBar } from '../core/new-tab-routing';
import { isOverlayCapableUrl, OverlayContinuityTracker } from '../core/overlay-continuity';
import { completeSettings } from '../core/settings';
import {
  mergeMru,
  orderTabsByMru,
  recordMruTab,
  removeMruTab,
  seedMruFromTabs,
  stepSwitcherIndex,
  type TabSwitcherItem,
  type TabSwitcherResponse,
} from '../core/tab-switcher';
import type { Command, CommandBarOpenMode, Settings, SpaceMeta } from '../core/types';
import {
  swLoadWallpaper,
  swRemoveWallpaper,
  swResolveWallpaper,
  swSaveWallpaper,
  type WallpaperRpcMessage,
} from '../core/wallpapers';
import { Engine } from './engine';
import { startNativeBridge } from './native-bridge';
import { ensureRoot } from './root';
import { syncShortcutsToBookmarks } from './shortcut-sync';
import { createRuntimeRouter, is, type RouteTable } from './runtime-router';
import { SPACE_META_SYNC_PREFIX, STORAGE_KEYS, stampTabActivity, storage } from './storage';

initDebugLogging();

const AUTO_ARCHIVE_ALARM = 'arcline:auto-archive';
const ONBOARDING_SEEN_KEY = 'arcline:onboardingSeen';
const engine = new Engine();
startNativeBridge(engine);
const lastActiveTabByWindow = new Map<number, number>();
const mruTabIdsByWindow = new Map<number, number[]>();
const overlayContinuity = new OverlayContinuityTracker();
const nativeSidePanelPorts = new Set<chrome.runtime.Port>();
let nativeSidePanelConnections = 0;
let nativeSidePanelMode: 'closed' | 'docked' | 'auto-fallback' = 'closed';
let autoFallbackRequestedUntil = 0;
let cachedCommandBarOpenMode: CommandBarOpenMode = 'popup';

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

function broadcastNativeSidePanelState(open: boolean): void {
  chrome.tabs
    .query({})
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
  })
  .catch(debugWarn('index: hydrate command bar mode'));

// MV3 Service Workers are terminated after ~30s idle, wiping the in-memory MRU / return-target maps.
// Rebuild them from `tab.lastAccessed` so Ctrl+Tab order and the Cmd+T → Esc return tab survive.
const tabStateHydrated: Promise<void> = chrome.tabs
  .query({})
  .then((allTabs) => {
    for (const [windowId, seeded] of seedMruFromTabs(allTabs)) {
      mruTabIdsByWindow.set(windowId, mergeMru(mruTabIdsByWindow.get(windowId) ?? [], seeded));
    }
    const latestContentByWindow = new Map<number, chrome.tabs.Tab>();
    for (const t of allTabs) {
      if (t.id === undefined || !isReturnableContentUrl(t.url ?? t.pendingUrl)) continue;
      const prev = latestContentByWindow.get(t.windowId);
      if (!prev || (t.lastAccessed ?? 0) > (prev.lastAccessed ?? 0)) {
        latestContentByWindow.set(t.windowId, t);
      }
    }
    for (const [windowId, t] of latestContentByWindow) {
      const url = t.url ?? t.pendingUrl;
      if (t.id === undefined || !url || lastContentTabByWindow.has(windowId)) continue;
      lastContentTabByWindow.set(windowId, { tabId: t.id, url });
    }
  })
  .catch(debugWarn('index: seed MRU from tabs'));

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

async function closeNativeSidePanel({ animate = true } = {}): Promise<void> {
  try {
    if (nativeSidePanelPorts.size > 0) {
      for (const port of nativeSidePanelPorts) {
        try {
          port.postMessage({ type: 'arcline:close-sidepanel', animate });
        } catch {
          // Ignore already disconnected port
        }
      }
      // Wait for Side Panel document(s) to finish slide-out animation & call window.close()
      const deadline = Date.now() + (animate ? 260 : 80);
      while (nativeSidePanelPorts.size > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
    }
    // Safety fallback if any Side Panel instance did not close via window.close()
    if (
      nativeSidePanelPorts.size > 0 ||
      nativeSidePanelConnections > 0 ||
      nativeSidePanelMode !== 'closed'
    ) {
      await chrome.sidePanel.setOptions({ enabled: false });
      await new Promise((r) => setTimeout(r, 35));
      await chrome.sidePanel.setOptions({ path: 'sidepanel.html', enabled: true });
    }
    nativeSidePanelPorts.clear();
    nativeSidePanelConnections = 0;
    setNativeSidePanelMode('closed');
    broadcastNativeSidePanelState(false);
  } catch (err) {
    console.warn('[Arcline] closeNativeSidePanel failed', err);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'arcline:native-sidepanel') return;
  nativeSidePanelPorts.add(port);
  nativeSidePanelConnections = nativeSidePanelPorts.size;
  if (nativeSidePanelMode === 'closed') {
    setNativeSidePanelMode(Date.now() < autoFallbackRequestedUntil ? 'auto-fallback' : 'docked');
  }
  broadcastNativeSidePanelState(true);
  port.onDisconnect.addListener(() => {
    nativeSidePanelPorts.delete(port);
    nativeSidePanelConnections = nativeSidePanelPorts.size;
    if (nativeSidePanelConnections === 0) {
      setNativeSidePanelMode('closed');
      broadcastNativeSidePanelState(false);
    }
  });
});

function updateActionHintForTab(tabId: number, url?: string): void {
  const capable = isOverlayCapableUrl(url);
  chrome.action
    .setTitle({
      tabId,
      title: capable
        ? 'Open Arcline Side Panel (⌃G / Alt+Shift+B)'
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
  void syncShortcutsToBookmarks(next);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  await bootstrap(true);
  if (details.reason === 'install') {
    try {
      const stored = await chrome.storage.local.get(ONBOARDING_SEEN_KEY);
      if (!stored[ONBOARDING_SEEN_KEY]) {
        await chrome.storage.local.set({ [ONBOARDING_SEEN_KEY]: true });
        const url = chrome.runtime.getURL('onboarding.html');
        const existing = await chrome.tabs.query({ url }).catch(() => []);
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
  command: 'next-space' | 'previous-space' | 'toggle-pin',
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

// NOTE: Do NOT mark this listener `async` before calling `chrome.sidePanel.open()` —
// Chrome requires `sidePanel.open()` to be invoked synchronously within the user gesture turn.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-sidebar') {
    const windowId = tab?.windowId;

    // Arc-style toggle:
    // 1. If the docked Side Panel is currently open -> close it (returns to floating-only mode).
    if (nativeSidePanelConnections > 0) {
      void closeNativeSidePanel();
      return;
    }

    // 2. Otherwise (whether floating overlay is open OR nothing is open):
    //    Close any floating overlay and open the persistent docked Side Panel synchronously
    //    within the user gesture turn.
    setNativeSidePanelMode('docked');
    if (tab?.id !== undefined) {
      chrome.tabs
        .sendMessage(tab.id, { arclineOverlay: 'close' })
        .catch(debugWarn('index: tabs.sendMessage'));
    }
    if (windowId !== undefined) {
      overlayContinuity.setWindowOpen(windowId, false);
      chrome.sidePanel
        .open({ windowId })
        .then(() => {
          broadcastNativeSidePanelState(true);
        })
        .catch((err) => {
          setNativeSidePanelMode('closed');
          console.warn('[Arcline] sidePanel.open failed', err);
        });
      return;
    }

    (async () => {
      const targetTab =
        tab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
      const winId = targetTab?.windowId;
      if (winId === undefined) return;
      if (targetTab?.id !== undefined) {
        chrome.tabs
          .sendMessage(targetTab.id, { arclineOverlay: 'close' })
          .catch(debugWarn('index: tabs.sendMessage'));
      }
      overlayContinuity.setWindowOpen(winId, false);
      await chrome.sidePanel
        .open({ windowId: winId })
        .then(() => broadcastNativeSidePanelState(true))
        .catch(() => {
          setNativeSidePanelMode('closed');
        });
    })();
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

const lastContentTabByWindow = new Map<number, { tabId: number; url: string }>();
const transientNewTabIds = new Set<number>();
const NATIVE_NEWTAB_RE = /^(?:chrome|brave):\/\/newtab\/?$/i;

function isNativeNewTabUrl(url?: string): boolean {
  return Boolean(url && NATIVE_NEWTAB_RE.test(url));
}

function isCommandBarTabUrl(url?: string): boolean {
  if (!url) return false;
  return url.startsWith(chrome.runtime.getURL('empty-space.html')) && url.includes('commandBar=1');
}

function isReturnableContentUrl(url?: string): url is string {
  return Boolean(
    url && !isNativeNewTabUrl(url) && !isCommandBarTabUrl(url) && isOverlayCapableUrl(url),
  );
}

function buildCommandBarTabUrl(returnTabId?: number, excludeTabId?: number): string {
  const validReturnId =
    returnTabId !== undefined && returnTabId !== excludeTabId ? returnTabId : undefined;
  return chrome.runtime.getURL(
    `empty-space.html?commandBar=1${validReturnId !== undefined ? `&returnTabId=${validReturnId}` : ''}`,
  );
}

function canPopupCommandBarOnUrl(url?: string): boolean {
  return Boolean(url && (isOverlayCapableUrl(url) || url.includes('/empty-space.html')));
}

function markTransientNewTab(tabId: number): void {
  transientNewTabIds.add(tabId);
  setTimeout(() => transientNewTabIds.delete(tabId), 2000);
}

/** Prefers the last content tab seen in this window, falling back to Chromium's opener. */
function resolveReturnTabId(
  windowId: number,
  createdTabId: number,
  openerTabId: number | undefined,
): number | undefined {
  const cached = lastContentTabByWindow.get(windowId)?.tabId;
  return cached !== undefined && cached !== createdTabId ? cached : openerTabId;
}

/**
 * Replaces the native `chrome://newtab` tab with a fresh Command Bar tab, so Brave never renders its
 * NTP / Customize bar and keyboard focus lands in the Command Bar. If creating the new tab fails,
 * navigates the NTP tab itself instead.
 */
function replaceWithCommandBarTab(
  windowId: number,
  createdTabId: number,
  returnTabId: number | undefined,
  { linkOpener = true }: { linkOpener?: boolean } = {},
): Promise<void> {
  const targetUrl = buildCommandBarTabUrl(returnTabId, createdTabId);
  const opener =
    linkOpener && returnTabId !== undefined && returnTabId !== createdTabId
      ? { openerTabId: returnTabId }
      : {};
  return chrome.tabs
    .create({ windowId, url: targetUrl, active: true, ...opener })
    .then(() => chrome.tabs.remove(createdTabId).catch(debugWarn('index: tabs.remove')))
    .catch(() =>
      chrome.tabs.update(createdTabId, { url: targetUrl }).catch(debugWarn('index: tabs.update')),
    )
    .then(() => undefined);
}

/**
 * Popup mode: closes the NTP tab, re-activates the previous webpage and opens the Command Bar modal
 * over it. Falls back to a Command Bar tab when that page's content script is not ready.
 */
function popupCommandBarOver(windowId: number, prevTabId: number, createdTabId: number): void {
  void chrome.tabs.update(prevTabId, { active: true }).catch(debugWarn('index: tabs.update'));
  void chrome.tabs.remove(createdTabId).catch(debugWarn('index: tabs.remove'));
  void chrome.tabs.sendMessage(prevTabId, { arclineCommandBar: 'open' }).catch(() => {
    void chrome.tabs
      .create({
        windowId,
        url: chrome.runtime.getURL('empty-space.html?commandBar=1'),
        active: true,
      })
      .catch(debugWarn('index: tabs.create command bar fallback'));
  });
}

/** Opener tab if it is a returnable webpage in the same window, else the most recently used one. */
async function findReturnableTab(
  windowId: number,
  createdTabId: number,
  openerTabId: number | undefined,
): Promise<chrome.tabs.Tab | undefined> {
  let prevTab: chrome.tabs.Tab | undefined;
  if (openerTabId !== undefined && openerTabId !== createdTabId) {
    prevTab = await chrome.tabs.get(openerTabId).catch(debugWarn('index: tabs.get'));
  }
  if (
    prevTab &&
    prevTab.windowId === windowId &&
    isReturnableContentUrl(prevTab.url ?? prevTab.pendingUrl)
  ) {
    return prevTab;
  }
  const allTabs = await chrome.tabs.query({ windowId }).catch(() => []);
  return (
    allTabs
      .filter(
        (t) =>
          t.id !== undefined &&
          t.id !== createdTabId &&
          isReturnableContentUrl(t.url ?? t.pendingUrl),
      )
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0] ?? prevTab
  );
}

/** Cmd+T handling once the Service Worker has to consult storage (cold start / cache miss). */
async function handleNativeNewTabSlow(tab: chrome.tabs.Tab, createdTabId: number): Promise<void> {
  const winId = tab.windowId;
  const settings = await storage.getSettings();
  cachedCommandBarOpenMode = settings.commandBarOpenMode;
  if (settings.commandBarOpenMode === 'newtab') {
    await replaceWithCommandBarTab(
      winId,
      createdTabId,
      resolveReturnTabId(winId, createdTabId, tab.openerTabId),
    );
    return;
  }
  const beforeId = lastActiveTabByWindow.get(winId) ?? tab.openerTabId;
  if (beforeId !== undefined && beforeId !== createdTabId) {
    const before = await chrome.tabs.get(beforeId).catch(() => undefined);
    const beforeUrl = before?.url ?? before?.pendingUrl;
    if (before && before.windowId === winId && beforeUrl && !canPopupCommandBarOnUrl(beforeUrl)) {
      transientNewTabIds.delete(createdTabId);
      await replaceWithCommandBarTab(winId, createdTabId, beforeId);
      return;
    }
  }
  const prevTab = await findReturnableTab(winId, createdTabId, tab.openerTabId);
  const prevUrl = prevTab?.url ?? prevTab?.pendingUrl;
  if (!prevTab?.id || !prevUrl || !canPopupCommandBarOnUrl(prevUrl)) {
    transientNewTabIds.delete(createdTabId);
    await replaceWithCommandBarTab(winId, createdTabId, prevTab?.id, { linkOpener: false });
    return;
  }
  lastContentTabByWindow.set(winId, { tabId: prevTab.id, url: prevUrl });
  popupCommandBarOver(winId, prevTab.id, createdTabId);
}

chrome.tabs.onCreated.addListener((tab) => {
  const initialUrl = tab.pendingUrl ?? tab.url;
  if (tab.id !== undefined && tab.active && isNativeNewTabUrl(initialUrl)) {
    const createdTabId = tab.id;
    const winId = tab.windowId;
    markTransientNewTab(createdTabId);
    // Fast synchronous paths (0 IPC roundtrips before acting) minimize visual flicker on Cmd+T.
    if (cachedCommandBarOpenMode === 'newtab') {
      void replaceWithCommandBarTab(
        winId,
        createdTabId,
        resolveReturnTabId(winId, createdTabId, tab.openerTabId),
      );
      return;
    }
    const cachedPrev = lastContentTabByWindow.get(winId);
    const route = routeNewTabCommandBar({
      createdTabId,
      previousActiveTabId: lastActiveTabByWindow.get(winId),
      lastOverlayTab: cachedPrev && {
        tabId: cachedPrev.tabId,
        canPopup: canPopupCommandBarOnUrl(cachedPrev.url),
      },
    });
    if (route.kind === 'popup') {
      popupCommandBarOver(winId, route.tabId, createdTabId);
      return;
    }
    if (route.kind === 'inPlace') {
      // brave://, chrome:// etc. can't host the popup: open the Command Bar tab right here
      // (Esc returns to that page) rather than jumping to another tab to show a popup.
      void replaceWithCommandBarTab(winId, createdTabId, route.returnTabId);
      return;
    }
    // Cold-start fallback when the Service Worker just woke up or Brave omitted openerTabId
    handleNativeNewTabSlow(tab, createdTabId).catch(() => transientNewTabIds.delete(createdTabId));
    return;
  }
  if (tab.id !== undefined) {
    const createdId = tab.id;
    engine.enqueue(() => stampTabActivity([createdId])).catch(debugWarn('index: stampTabActivity'));
    updateActionHintForTab(tab.id, initialUrl);
  }
  engine.scheduleReconcile(tab.windowId);
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (transientNewTabIds.has(tabId)) return;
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
        lastContentTabByWindow.set(windowId, { tabId, url });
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
        setNativeSidePanelMode('auto-fallback');
        chrome.sidePanel.open({ tabId }).catch(() => {
          chrome.sidePanel.open({ windowId }).catch(() => {
            if (nativeSidePanelConnections === 0 && Date.now() >= autoFallbackRequestedUntil) {
              setNativeSidePanelMode('closed');
            }
          });
        });
      }
      if (shouldOpenOverlay && nativeSidePanelConnections === 0) {
        notifyOverlayOpen(tabId);
      }
    })
    .catch(debugWarn('index: onActivated overlay continuity'));
  engine.onTabActivated(tabId, windowId).catch((err) => console.warn('[Arcline] onActivated', err));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    if (tab.active && isReturnableContentUrl(changeInfo.url)) {
      lastContentTabByWindow.set(tab.windowId, { tabId, url: changeInfo.url });
    }
    updateActionHintForTab(tabId, changeInfo.url);
    if (
      tab.active &&
      !isOverlayCapableUrl(changeInfo.url) &&
      !isNativeNewTabUrl(changeInfo.url) &&
      nativeSidePanelConnections === 0 &&
      Date.now() >= autoFallbackRequestedUntil
    ) {
      setNativeSidePanelMode('auto-fallback');
      chrome.sidePanel.open({ tabId }).catch(() => {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {
          if (nativeSidePanelConnections === 0 && Date.now() >= autoFallbackRequestedUntil) {
            setNativeSidePanelMode('closed');
          }
        });
      });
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
    engine.onTabUpdated(tabId, changeInfo.url).catch(debugWarn('index: onTabUpdated'));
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
  transientNewTabIds.delete(tabId);
  const mru = mruTabIdsByWindow.get(removeInfo.windowId);
  if (mru) mruTabIdsByWindow.set(removeInfo.windowId, removeMruTab(mru, tabId));
  if (lastContentTabByWindow.get(removeInfo.windowId)?.tabId === tabId) {
    lastContentTabByWindow.delete(removeInfo.windowId);
  }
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
  overlayContinuity.onWindowFocusChanged(focusedWindowId, chrome.windows.WINDOW_ID_NONE);
});

chrome.windows.onRemoved.addListener((windowId) => {
  lastActiveTabByWindow.delete(windowId);
  lastContentTabByWindow.delete(windowId);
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

const FRAME_TOKEN_TTL_MS = 10 * 60 * 1000;
const FRAME_TOKENS_SESSION_KEY = 'arcline:frameTokens';
type FrameTokenEntry = { kind: 'overlay' | 'modal'; tabId: number; expiresAt: number };
const issuedFrameTokens = new Map<string, FrameTokenEntry>();
let frameTokensHydrated = false;
let frameTokensHydrationPromise: Promise<void> | null = null;

function pruneExpiredFrameTokens(now: number): void {
  for (const [token, entry] of issuedFrameTokens) {
    if (entry.expiresAt <= now) issuedFrameTokens.delete(token);
  }
}

async function persistFrameTokens(): Promise<void> {
  try {
    const obj: Record<string, FrameTokenEntry> = {};
    for (const [token, entry] of issuedFrameTokens) {
      obj[token] = entry;
    }
    await chrome.storage.session?.set?.({ [FRAME_TOKENS_SESSION_KEY]: obj });
  } catch {
    // Ignore if session storage is unavailable
  }
}

async function ensureFrameTokensHydrated(): Promise<void> {
  if (frameTokensHydrated) return;
  if (!frameTokensHydrationPromise) {
    frameTokensHydrationPromise = (async () => {
      try {
        const stored = await chrome.storage.session?.get?.(FRAME_TOKENS_SESSION_KEY);
        const map = stored?.[FRAME_TOKENS_SESSION_KEY] as
          | Record<string, FrameTokenEntry>
          | undefined;
        if (map && typeof map === 'object') {
          const now = Date.now();
          for (const [token, entry] of Object.entries(map)) {
            if (entry && entry.expiresAt > now && !issuedFrameTokens.has(token)) {
              issuedFrameTokens.set(token, entry);
            }
          }
        }
      } catch {
        // Ignore if session storage is unavailable
      } finally {
        frameTokensHydrated = true;
      }
    })();
  }
  await frameTokensHydrationPromise;
}

async function issueFrameToken(kind: 'overlay' | 'modal', tabId: number): Promise<string> {
  await ensureFrameTokensHydrated();
  const now = Date.now();
  pruneExpiredFrameTokens(now);
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  issuedFrameTokens.set(token, { kind, tabId, expiresAt: now + FRAME_TOKEN_TTL_MS });
  await persistFrameTokens();
  return token;
}

async function verifyFrameToken(
  token: string,
  kind: 'overlay' | 'modal',
  tabId: number | undefined,
): Promise<boolean> {
  await ensureFrameTokensHydrated();
  const now = Date.now();
  pruneExpiredFrameTokens(now);
  const entry = issuedFrameTokens.get(token);
  if (!entry || entry.kind !== kind || entry.expiresAt <= now) return false;
  if (tabId !== undefined && entry.tabId !== tabId) return false;
  return true;
}

type TriggerCommand = 'open-command-bar' | 'next-space' | 'previous-space' | 'toggle-pin';
type FrameKind = 'overlay' | 'modal';
type CloseNativeSidePanelOptions = { reopenFloatingOverlay?: boolean; windowId?: number };

const isFrameKind = is.literal<FrameKind>('overlay', 'modal');

async function buildTabSwitcherList(
  windowId: number,
  activeTabId: number | undefined,
  direction: 1 | -1,
): Promise<TabSwitcherResponse> {
  // A cold-started worker may receive Ctrl+Tab before the MRU seed resolves.
  await tabStateHydrated;
  const [tabs, activeSpaces, spaceMeta] = await Promise.all([
    chrome.tabs.query({ windowId }).catch((): chrome.tabs.Tab[] => []),
    storage.getActiveSpaces().catch((): Record<number, string> => ({})),
    storage.getSpaceMeta().catch((): Record<string, SpaceMeta> => ({})),
  ]);
  const ordered = orderTabsByMru<chrome.tabs.Tab>(tabs, mruTabIdsByWindow.get(windowId) ?? [], 6);
  const activeSpaceId = activeSpaces[windowId];
  let accentHex: string | undefined;
  if (activeSpaceId) {
    const [spaceNode] = await chrome.bookmarks.get(activeSpaceId).catch(() => []);
    const byId = spaceMeta[`id:${activeSpaceId}`];
    const byName = spaceNode?.title ? spaceMeta[spaceNode.title] : undefined;
    accentHex = (byId?.theme ?? byName?.theme)?.nodes?.[0]?.hex;
  }
  const items: TabSwitcherItem[] = [];
  for (const t of ordered) {
    if (t.id === undefined) continue;
    const url = t.url ?? t.pendingUrl ?? '';
    items.push({
      id: t.id,
      title: t.title || url || 'Tab',
      url,
      favIconUrl: t.favIconUrl,
      active: t.id === activeTabId,
    });
  }
  const selectedIndex = items.length > 1 ? stepSwitcherIndex(0, direction, items.length) : 0;
  return { items, selectedIndex, accentHex };
}

async function runWallpaperRpc(rpc: WallpaperRpcMessage): Promise<unknown> {
  if (rpc.op === 'save') {
    await swSaveWallpaper(rpc.key, rpc.dataUrl, rpc.name, rpc.mime);
    return { ok: true };
  }
  if (rpc.op === 'remove') {
    await swRemoveWallpaper(rpc.key);
    return { ok: true };
  }
  if (rpc.op === 'load') return { ok: true, result: await swLoadWallpaper(rpc.key) };
  if (rpc.op === 'resolve') return { ok: true, result: await swResolveWallpaper(rpc.spaceId) };
  return { ok: false, error: 'Unknown wallpaper operation' };
}

async function closeNativeSidePanelAndMaybeReopen(
  opts: CloseNativeSidePanelOptions,
): Promise<void> {
  await closeNativeSidePanel();
  if (!opts.reopenFloatingOverlay) return;
  const winId =
    opts.windowId ??
    (
      await chrome.windows
        .getLastFocused({ windowTypes: ['normal'] })
        .catch(debugWarn('index: windows.getLastFocused'))
    )?.id;
  if (winId === undefined) return;
  const [activeTab] = await chrome.tabs.query({ active: true, windowId: winId }).catch(() => []);
  const url = activeTab?.url ?? activeTab?.pendingUrl;
  if (activeTab?.id !== undefined && isOverlayCapableUrl(url)) {
    overlayContinuity.setWindowOpen(winId, true);
    setTimeout(() => {
      if (activeTab.id !== undefined) notifyOverlayOpen(activeTab.id);
    }, 40);
  }
}

async function initOrZoomResponse(
  sender: chrome.runtime.MessageSender,
  isInit: boolean,
): Promise<{ zoom: number; autoOpen: boolean; nativeSidePanelOpen: boolean }> {
  const tabId = sender.tab?.id;
  const windowId = sender.tab?.windowId;
  const nativeSidePanelOpen = nativeSidePanelConnections > 0;
  const autoOpen =
    isInit && windowId !== undefined && !nativeSidePanelOpen
      ? overlayContinuity.shouldAutoOpenOnInit(
          windowId,
          Boolean(sender.tab?.active),
          sender.tab?.url,
        )
      : false;
  if (tabId === undefined) return { zoom: 1, autoOpen, nativeSidePanelOpen };
  const zoom = await chrome.tabs.getZoom(tabId).catch(() => 1);
  return { zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1, autoOpen, nativeSidePanelOpen };
}

/**
 * Runtime message routes, in match order. `policy` is the single source of truth for who may send
 * each message; see `runtime-router.ts`.
 */
const runtimeRoutes: RouteTable<chrome.runtime.MessageSender> = {
  arclineGetTabSwitcherList: {
    policy: 'tab',
    validate: (v): v is { direction?: 1 | -1 } => is.object(v),
    handle: async (p: { direction?: 1 | -1 }, sender) => {
      const winId = sender.tab?.windowId;
      if (winId === undefined) return { ok: false };
      const data = await buildTabSwitcherList(winId, sender.tab?.id, p.direction === -1 ? -1 : 1);
      return { ok: true, data };
    },
  },
  arclineSwitchTabId: {
    policy: 'tab',
    validate: is.number,
    handle: (tabId: number) => {
      void chrome.tabs.update(tabId, { active: true }).catch(debugWarn('index: tabs.update'));
      return { ok: true };
    },
  },
  arclineIssueFrameToken: {
    policy: 'tab',
    validate: isFrameKind,
    handle: async (kind: FrameKind, sender) => {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return { ok: false };
      try {
        return { ok: true, token: await issueFrameToken(kind, tabId) };
      } catch {
        return { ok: false };
      }
    },
  },
  arclineVerifyFrameToken: {
    policy: 'extensionPage',
    validate: (v): v is { token: string; kind: FrameKind } =>
      is.object(v) && is.string(v.token) && isFrameKind(v.kind),
    handle: async (p: { token: string; kind: FrameKind }, sender) => ({
      ok: await verifyFrameToken(p.token, p.kind, sender.tab?.id),
    }),
  },
  arclineWallpaper: {
    policy: 'extensionPage',
    validate: (v): v is WallpaperRpcMessage => is.object(v) && is.string(v.op),
    handle: (rpc: WallpaperRpcMessage) => runWallpaperRpc(rpc),
  },
  arclineTriggerCommand: {
    // Overlay keyboard shortcuts (content script) and the Onboarding page
    policy: 'any',
    validate: is.literal<TriggerCommand>(
      'open-command-bar',
      'next-space',
      'previous-space',
      'toggle-pin',
    ),
    handle: async (trigger: TriggerCommand, sender) => {
      try {
        if (trigger === 'open-command-bar') await runOpenCommandBar(sender.tab);
        else await runSpaceOrPinCommand(trigger, sender.tab);
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
  },
  arclineOpenFavoriteUrl: {
    policy: 'tab',
    validate: is.string,
    handle: async (url: string, sender) => {
      const windowId =
        sender.tab?.windowId ??
        (
          await chrome.windows
            .getLastFocused({ windowTypes: ['normal'] })
            .catch(debugWarn('index: windows.getLastFocused'))
        )?.id;
      if (windowId !== undefined) {
        await engine.run({ type: 'openFavoriteByUrl', windowId, url });
      }
      return { ok: true };
    },
  },
  arclineSetSidePanelMode: {
    policy: 'extensionPage',
    validate: is.literal('docked', 'auto-fallback'),
    handle: (mode: 'docked' | 'auto-fallback') => {
      autoFallbackRequestedUntil = mode === 'auto-fallback' ? Date.now() + 2500 : 0;
      setNativeSidePanelMode(mode);
      return { ok: true };
    },
  },
  arclineCloseNativeSidePanel: {
    policy: 'extensionPage',
    validate: (v): v is true | CloseNativeSidePanelOptions => v === true || is.object(v),
    handle: async (p: true | CloseNativeSidePanelOptions) => {
      await closeNativeSidePanelAndMaybeReopen(p === true ? {} : p);
      return { ok: true };
    },
  },
  arclineOverlayState: {
    policy: 'tab',
    validate: is.literal('open', 'closed'),
    handle: (state: 'open' | 'closed', sender) => {
      const windowId = sender.tab?.windowId;
      if (windowId !== undefined) {
        overlayContinuity.reportOverlayState(windowId, Boolean(sender.tab?.active), state);
      }
      return { ok: true };
    },
  },
  arclineInit: {
    policy: 'tab',
    validate: is.literal(true),
    handle: (_: true, sender) => initOrZoomResponse(sender, true),
  },
  arclineGetZoom: {
    policy: 'tab',
    validate: is.literal(true),
    handle: (_: true, sender) => initOrZoomResponse(sender, false),
  },
  // Privileged Arcline commands: only from extension pages, never from webpage content scripts.
  arclineCommand: {
    policy: 'extensionPage',
    validate: (v): v is Command => is.object(v) && is.string(v.type),
    handle: async (cmd: Command) => {
      if (cmd.type === 'closeNativeSidePanel') {
        await closeNativeSidePanel();
        return { ok: true };
      }
      try {
        return { ok: true, result: await engine.run(cmd) };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
  },
};

chrome.runtime.onMessage.addListener(
  createRuntimeRouter(runtimeRoutes, () => chrome.runtime.getURL('')),
);
