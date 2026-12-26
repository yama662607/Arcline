// The Tab Switcher's own window is not browsing: keep it out of MRU, tab activity, the side panel
// auto-dock and overlay continuity. Its tab is created before it is activated.
export function createSwitcherWindows() {
  const viewUrl = chrome.runtime.getURL('tab-switcher.html');
  const tabs = new Set<number>();
  const windows = new Set<number>();
  return {
    trackCreated(tab: Pick<chrome.tabs.Tab, 'id' | 'url' | 'pendingUrl' | 'windowId'>) {
      if (tab.id === undefined || !(tab.pendingUrl ?? tab.url)?.startsWith(viewUrl)) return false;
      tabs.add(tab.id);
      windows.add(tab.windowId);
      return true;
    },
    hasTab: (id: number) => tabs.has(id),
    hasWindow: (id: number) => windows.has(id),
    removeTab: (id: number) => tabs.delete(id),
    removeWindow: (id: number) => windows.delete(id),
  };
}
