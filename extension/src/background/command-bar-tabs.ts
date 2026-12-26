import { debugFallback, debugWarn } from '../shared/debug-log';
import { routeNewTabCommandBar } from '../core/new-tab-routing';
import { isOverlayCapableUrl } from '../core/overlay-continuity';
import type { CommandBarOpenMode, Settings } from '../core/types';

const NATIVE_NEWTAB_RE = /^(?:chrome|brave):\/\/newtab\/?$/i;

export function isNativeNewTabUrl(url?: string): boolean {
  return Boolean(url && NATIVE_NEWTAB_RE.test(url));
}

export function isCommandBarTabUrl(url?: string): boolean {
  if (!url) return false;
  return url.startsWith(chrome.runtime.getURL('empty-space.html')) && url.includes('commandBar=1');
}

export function isReturnableContentUrl(url?: string): url is string {
  return Boolean(
    url && !isNativeNewTabUrl(url) && !isCommandBarTabUrl(url) && isOverlayCapableUrl(url),
  );
}

export interface CommandBarTabDeps {
  getOpenMode(): CommandBarOpenMode;
  setOpenMode(mode: CommandBarOpenMode): void;
  getLastActiveTabId(windowId: number): number | undefined;
  getSettings(): Promise<Settings>;
}

/**
 * Cmd+T / native new-tab interception. Owns the return-tab cache that a Service Worker restart
 * rebuilds from `tab.lastAccessed`.
 */
export function createCommandBarTabController(deps: CommandBarTabDeps) {
  const lastContentTabByWindow = new Map<number, { tabId: number; url: string }>();
  const transientNewTabIds = new Set<number>();

  function markTransientNewTab(tabId: number): void {
    transientNewTabIds.add(tabId);
    setTimeout(() => transientNewTabIds.delete(tabId), 2000);
  }

  function resolveReturnTabId(
    windowId: number,
    createdTabId: number,
    openerTabId: number | undefined,
  ): number | undefined {
    const cached = lastContentTabByWindow.get(windowId)?.tabId;
    return cached !== undefined && cached !== createdTabId ? cached : openerTabId;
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
      .then(() =>
        chrome.tabs.remove(createdTabId).catch(debugWarn('command-bar-tabs: tabs.remove')),
      )
      .catch((err: unknown) => {
        debugWarn('command-bar-tabs: tabs.create')(err);
        return chrome.tabs
          .update(createdTabId, { url: targetUrl })
          .catch(debugWarn('command-bar-tabs: tabs.update'));
      })
      .then(() => undefined);
  }

  /** Popup mode: closes the NTP tab and opens the Command Bar modal over the previous webpage. */
  function popupCommandBarOver(windowId: number, prevTabId: number, createdTabId: number): void {
    void chrome.tabs
      .update(prevTabId, { active: true })
      .catch(debugWarn('command-bar-tabs: tabs.update'));
    void chrome.tabs.remove(createdTabId).catch(debugWarn('command-bar-tabs: tabs.remove'));
    void chrome.tabs.sendMessage(prevTabId, { arclineCommandBar: 'open' }).catch((err: unknown) => {
      debugWarn('command-bar-tabs: open modal')(err);
      void chrome.tabs
        .create({
          windowId,
          url: chrome.runtime.getURL('empty-space.html?commandBar=1'),
          active: true,
        })
        .catch(debugWarn('command-bar-tabs: tabs.create fallback'));
    });
  }

  async function findReturnableTab(
    windowId: number,
    createdTabId: number,
    openerTabId: number | undefined,
  ): Promise<chrome.tabs.Tab | undefined> {
    let prevTab: chrome.tabs.Tab | undefined;
    if (openerTabId !== undefined && openerTabId !== createdTabId) {
      prevTab = await chrome.tabs.get(openerTabId).catch(debugWarn('command-bar-tabs: tabs.get'));
    }
    if (
      prevTab &&
      prevTab.windowId === windowId &&
      isReturnableContentUrl(prevTab.url ?? prevTab.pendingUrl)
    ) {
      return prevTab;
    }
    const allTabs = await chrome.tabs
      .query({ windowId })
      .catch(debugFallback('command-bar-tabs: tabs.query', [] as chrome.tabs.Tab[]));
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

  async function handleNativeNewTabSlow(tab: chrome.tabs.Tab, createdTabId: number): Promise<void> {
    const winId = tab.windowId;
    const settings = await deps.getSettings();
    deps.setOpenMode(settings.commandBarOpenMode);
    if (settings.commandBarOpenMode === 'newtab') {
      await replaceWithCommandBarTab(
        winId,
        createdTabId,
        resolveReturnTabId(winId, createdTabId, tab.openerTabId),
      );
      return;
    }
    const beforeId = deps.getLastActiveTabId(winId) ?? tab.openerTabId;
    if (beforeId !== undefined && beforeId !== createdTabId) {
      const before = await chrome.tabs
        .get(beforeId)
        .catch(debugFallback('command-bar-tabs: tabs.get', undefined));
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

  return {
    isTransient(tabId: number): boolean {
      return transientNewTabIds.has(tabId);
    },
    clearTransient(tabId: number): void {
      transientNewTabIds.delete(tabId);
    },
    noteContentTab(windowId: number, tabId: number, url: string): void {
      lastContentTabByWindow.set(windowId, { tabId, url });
    },
    contentTabId(windowId: number): number | undefined {
      return lastContentTabByWindow.get(windowId)?.tabId;
    },
    forgetTab(windowId: number, tabId: number): void {
      transientNewTabIds.delete(tabId);
      if (lastContentTabByWindow.get(windowId)?.tabId === tabId) {
        lastContentTabByWindow.delete(windowId);
      }
    },
    forgetWindow(windowId: number): void {
      lastContentTabByWindow.delete(windowId);
    },
    seedContentTabs(allTabs: readonly chrome.tabs.Tab[]): void {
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
    },
    /**
     * Handles a native new-tab create. Returns true when this tab is the browser's NTP and the
     * caller should not also record it as an ordinary tab.
     */
    consumeNativeNewTab(tab: chrome.tabs.Tab): boolean {
      const initialUrl = tab.pendingUrl ?? tab.url;
      if (tab.id === undefined || !tab.active || !isNativeNewTabUrl(initialUrl)) return false;
      const createdTabId = tab.id;
      const winId = tab.windowId;
      markTransientNewTab(createdTabId);
      if (deps.getOpenMode() === 'newtab') {
        void replaceWithCommandBarTab(
          winId,
          createdTabId,
          resolveReturnTabId(winId, createdTabId, tab.openerTabId),
        );
        return true;
      }
      const cachedPrev = lastContentTabByWindow.get(winId);
      const route = routeNewTabCommandBar({
        createdTabId,
        previousActiveTabId: deps.getLastActiveTabId(winId),
        lastOverlayTab: cachedPrev && {
          tabId: cachedPrev.tabId,
          canPopup: canPopupCommandBarOnUrl(cachedPrev.url),
        },
      });
      if (route.kind === 'popup') {
        popupCommandBarOver(winId, route.tabId, createdTabId);
        return true;
      }
      if (route.kind === 'inPlace') {
        void replaceWithCommandBarTab(winId, createdTabId, route.returnTabId);
        return true;
      }
      handleNativeNewTabSlow(tab, createdTabId).catch((err: unknown) => {
        debugWarn('command-bar-tabs: slow new tab')(err);
        transientNewTabIds.delete(createdTabId);
      });
      return true;
    },
  };
}
