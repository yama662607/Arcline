import { useEffect, useState } from 'react';
import type { CommandBarTab } from '../core/command-bar';
import { debugWarn } from '../shared/debug-log';

export function toCommandBarTab(tab: chrome.tabs.Tab): CommandBarTab | undefined {
  if (tab.id === undefined || tab.windowId === undefined) return undefined;
  const url = tab.url ?? tab.pendingUrl ?? '';
  if (!url) return undefined;
  return {
    id: tab.id,
    windowId: tab.windowId,
    title: tab.title ?? url,
    url,
    favIconUrl: tab.favIconUrl,
    active: tab.active,
  };
}

/**
 * Open tabs across windows in the host's browsing mode, kept live via `chrome.tabs` events so titles, favicons and the
 * active tab stay current while the Command Bar is open.
 */
export function useOpenTabs(): { tabs: CommandBarTab[]; loaded: boolean } {
  const [tabs, setTabs] = useState<CommandBarTab[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      setLoaded(true);
      return;
    }
    let revision = 0;
    let applied = 0;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const request = ++revision;
      void Promise.all([chrome.tabs.query({}), chrome.windows.getCurrent()])
        .then(([all, host]) => {
          if (!active || request < applied) return;
          applied = request;
          const visible =
            typeof host.incognito === 'boolean'
              ? all.filter((tab) => tab.incognito === host.incognito)
              : [];
          setTabs(visible.map(toCommandBarTab).filter((t): t is CommandBarTab => t !== undefined));
          setLoaded(true);
        })
        .catch((err: unknown) => {
          debugWarn('command-bar: tabs.query')(err);
          if (active && request > applied) {
            applied = request;
            setTabs([]);
            setLoaded(true);
          }
        });
    };
    // A tab that keeps updating its title must not postpone the first usable snapshot.
    const scheduleRefresh = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        refresh();
      }, 40);
    };
    const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.title !== undefined || info.favIconUrl !== undefined || info.url !== undefined) {
        scheduleRefresh();
      }
    };

    refresh();
    chrome.tabs.onCreated.addListener(scheduleRefresh);
    chrome.tabs.onRemoved.addListener(scheduleRefresh);
    chrome.tabs.onActivated.addListener(scheduleRefresh);
    chrome.tabs.onAttached.addListener(scheduleRefresh);
    chrome.tabs.onDetached.addListener(scheduleRefresh);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      chrome.tabs.onCreated.removeListener(scheduleRefresh);
      chrome.tabs.onRemoved.removeListener(scheduleRefresh);
      chrome.tabs.onActivated.removeListener(scheduleRefresh);
      chrome.tabs.onAttached.removeListener(scheduleRefresh);
      chrome.tabs.onDetached.removeListener(scheduleRefresh);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  return { tabs, loaded };
}
