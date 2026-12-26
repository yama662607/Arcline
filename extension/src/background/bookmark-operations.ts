import { debugWarn } from '../shared/debug-log';
import { findBookmark, isSafeNavigableUrl, pinsIn, tabUrl } from '../core/snapshot';
import { boundTab, boundTabIds, loadContext } from './context';
import { retry } from './queue';
import { setBinding, setLastPage } from '../shared/storage';
import { keepActiveInSpace } from './tab-operations';

export async function moveBookmarkSafe(
  id: string,
  parentId: string,
  index?: number,
): Promise<void> {
  const [node] = await chrome.bookmarks.get(id);
  if (!node) return;
  let targetIndex = index;
  if (
    targetIndex !== undefined &&
    node.parentId === parentId &&
    node.index !== undefined &&
    node.index < targetIndex
  ) {
    targetIndex -= 1;
  }
  const children = await chrome.bookmarks.getChildren(parentId);
  const maxIndex = node.parentId === parentId ? Math.max(0, children.length - 1) : children.length;
  if (targetIndex !== undefined) {
    targetIndex = Math.max(0, Math.min(targetIndex, maxIndex));
  }
  await chrome.bookmarks.move(id, { parentId, index: targetIndex });
}

export async function deleteBookmarkCascade(windowId: number, id: string): Promise<void> {
  const ctx = await loadContext(windowId);
  const node = findBookmark(ctx.root, id);
  if (!node) return;
  const affectedPinIds = new Set(pinsIn(node).map((p) => p.id));
  affectedPinIds.add(id);

  // Close bound tabs across all windows before removing bookmark
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  for (const win of windows) {
    if (win.id === undefined) continue;
    const wctx = await loadContext(win.id);
    const closingIds: number[] = [];
    for (const pinId of affectedPinIds) {
      closingIds.push(...boundTabIds(wctx, pinId));
    }
    if (closingIds.length > 0) {
      await keepActiveInSpace(wctx, closingIds);
      await retry(() => chrome.tabs.remove(closingIds)).catch(debugWarn('engine: tabs.remove'));
      for (const tid of closingIds) {
        await setBinding(tid, undefined);
      }
    }
  }

  if (node.url !== undefined) {
    await chrome.bookmarks.remove(id).catch(debugWarn('engine: bookmarks.remove'));
  } else {
    await chrome.bookmarks.removeTree(id).catch(debugWarn('engine: bookmarks.removeTree'));
  }
}

export async function unloadBoundTab(windowId: number, bookmarkId: string) {
  const ctx = await loadContext(windowId);
  const tabId = boundTab(ctx, bookmarkId)?.id;
  if (tabId === undefined) return;
  await keepActiveInSpace(ctx, [tabId]);
  await retry(() => chrome.tabs.remove(tabId));
  await setBinding(tabId, undefined);
  return;
}

export async function resetBoundTab(windowId: number, bookmarkId: string) {
  const ctx = await loadContext(windowId);
  const tabId = boundTab(ctx, bookmarkId)?.id;
  const url = findBookmark(ctx.root, bookmarkId)?.url;
  if (tabId !== undefined && isSafeNavigableUrl(url)) {
    await retry(() => chrome.tabs.update(tabId, { url }));
  }
  return;
}

export async function replaceBookmarkUrl(windowId: number, bookmarkId: string) {
  const ctx = await loadContext(windowId);
  const tab = boundTab(ctx, bookmarkId);
  const nextUrl = tab && tabUrl(tab);
  if (!isSafeNavigableUrl(nextUrl)) return;
  await chrome.bookmarks.update(bookmarkId, { url: nextUrl });
  await setLastPage(bookmarkId, nextUrl);
  return;
}
