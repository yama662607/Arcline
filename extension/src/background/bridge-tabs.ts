import { isSafeNavigableUrl, spaceFolders } from '../core/snapshot';
import type { BookmarkNode } from '../core/types';
import { loadRoot } from '../shared/root';
import { resolveNormalWindowId, resolveSpaceByIdOrName } from './bridge-context';

export async function listTabs() {
  const rawTabs = await chrome.tabs.query({});
  const tabs = rawTabs
    .filter((t): t is chrome.tabs.Tab & { id: number; url: string } => {
      return (
        t.incognito === false &&
        typeof t.id === 'number' &&
        typeof t.url === 'string' &&
        /^https?:\/\//i.test(t.url) &&
        isSafeNavigableUrl(t.url)
      );
    })
    .sort((a, b) => {
      if (Boolean(a.active) !== Boolean(b.active)) return a.active ? -1 : 1;
      return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
    })
    .map((t) => ({
      id: t.id,
      windowId: t.windowId,
      title: t.title || t.url,
      url: t.url,
      active: Boolean(t.active),
      favIconUrl: t.favIconUrl ?? null,
      audible: Boolean(t.audible),
      muted: Boolean(t.mutedInfo?.muted),
    }));
  return { tabs };
}

export async function focusTab(params: Record<string, unknown>) {
  const tabId = typeof params.tabId === 'number' ? params.tabId : Number(params.tabId);
  if (!Number.isInteger(tabId) || tabId < 0) throw new Error('A valid tabId is required.');
  const tab = await chrome.tabs.get(tabId);
  if (tab.incognito !== false) throw new Error('Tab is unavailable.');
  await chrome.tabs.update(tabId, { active: true });
  if (typeof tab.windowId === 'number') {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  }
  return { focused: true, tabId, windowId: tab.windowId, url: tab.url ?? null };
}

export async function pinActiveTab(params: Record<string, unknown>) {
  const windowId = await resolveNormalWindowId();
  const [activeTab] = await chrome.tabs.query({ windowId, active: true });
  if (activeTab?.incognito !== false || activeTab.windowId !== windowId)
    throw new Error('Active tab is unavailable.');
  const url = activeTab.url?.trim() ?? '';
  if (!/^https?:\/\//i.test(url) || !isSafeNavigableUrl(url)) {
    throw new Error('The active tab does not have a pinnable http(s) URL.');
  }
  const spaceRef = typeof params.space === 'string' ? params.space.trim() : '';
  let space: BookmarkNode;
  if (spaceRef) {
    space = await resolveSpaceByIdOrName(spaceRef);
  } else {
    const { ids, root } = await loadRoot();
    const spaces = spaceFolders(root, ids.favoritesId);
    const first = spaces[0];
    if (!first) throw new Error('No Arcline Space found.');
    space = first;
  }
  const title = activeTab.title?.trim() || url;
  const created = await chrome.bookmarks.create({ parentId: space.id, title, url });
  return { id: created.id, title: created.title, url: created.url, space: space.title };
}
