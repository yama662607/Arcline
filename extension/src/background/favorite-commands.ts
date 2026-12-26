import {
  deleteBookmarkCascade,
  moveBookmarkSafe,
  replaceBookmarkUrl,
  resetBoundTab,
  unloadBoundTab,
} from './bookmark-operations';
import { focusTab, openTabInSpace } from './tab-operations';
import { debugWarn } from '../shared/debug-log';
import { findFavoriteUrlMatch } from '../core/shortcut-keys';
import { favoritesFolder, findBookmark, isSafeNavigableUrl, tabUrl } from '../core/snapshot';
import type { CommandOf } from '../core/types';
import { activeSpaceOf, boundTab, boundTabIds, loadContext } from './context';
import { retry } from './queue';
import { ensureRoot } from '../shared/root';
import { setBinding, setLastPage } from '../shared/storage';

/**
 * Puts a favorite in `slot` (0-based index in the folder after the move).
 * Chrome decrements the index when an item moves forward inside the same folder,
 * so that case is passed one past the slot. `moveBookmarkSafe` clamps that away.
 */
async function moveFavoriteToSlot(id: string, parentId: string, slot: number): Promise<void> {
  const [node] = await chrome.bookmarks.get(id);
  if (!node) return;
  const children = await chrome.bookmarks.getChildren(parentId);
  const from = node.parentId === parentId ? node.index : undefined;
  if (from === slot) return;
  const chromeIndex = from !== undefined && from < slot ? slot + 1 : slot;
  const index = Math.max(0, Math.min(chromeIndex, children.length));
  await chrome.bookmarks.move(id, { parentId, index });
}

export async function openFavorite(cmd: CommandOf<'openFavorite'>) {
  const ctx = await loadContext(cmd.windowId);
  const existing = boundTab(ctx, cmd.favoriteId);
  if (existing?.id !== undefined) {
    await focusTab(existing.id);
    return existing.id;
  }
  const fav = findBookmark(ctx.root, cmd.favoriteId);
  if (!isSafeNavigableUrl(fav?.url)) return;
  const tab = await chrome.tabs.create({
    windowId: cmd.windowId,
    url: fav.url,
    pinned: true,
    active: true,
  });
  if (tab.id !== undefined) {
    await setBinding(tab.id, { kind: 'favorite', id: fav.id });
    await setLastPage(fav.id, fav.url);
  }
  return tab.id;
}

export async function addFavorite(cmd: CommandOf<'addFavorite'>) {
  const ctx = await loadContext(cmd.windowId);
  const binding = ctx.bindings[cmd.tabId];
  if (binding?.kind === 'pin') {
    return favoritePin({
      type: 'favoritePin',
      windowId: cmd.windowId,
      pinId: binding.id,
      index: cmd.index,
    });
  }
  const tab = ctx.tabs.find((t) => t.id === cmd.tabId);
  const url = tab && tabUrl(tab);
  if (!tab || !isSafeNavigableUrl(url)) return;
  const created = await chrome.bookmarks.create({
    parentId: ctx.ids.favoritesId,
    index: cmd.index,
    title: tab.title || url,
    url,
  });
  await setBinding(cmd.tabId, { kind: 'favorite', id: created.id });
  await setLastPage(created.id, url);
  await retry(() => chrome.tabs.update(cmd.tabId, { pinned: true }));
  return created.id;
}

export async function addUrlFavorite(cmd: CommandOf<'addUrlFavorite'>) {
  if (!isSafeNavigableUrl(cmd.url)) return;
  const safeUrl = cmd.url.trim();
  const ids = await ensureRoot();
  const created = await chrome.bookmarks.create({
    parentId: ids.favoritesId,
    index: cmd.index,
    title: cmd.title || safeUrl,
    url: safeUrl,
  });
  return created.id;
}

export async function favoritePin(cmd: CommandOf<'favoritePin'>) {
  const ctx = await loadContext(cmd.windowId);
  await moveBookmarkSafe(cmd.pinId, ctx.ids.favoritesId, cmd.index);
  for (const tabId of boundTabIds(ctx, cmd.pinId)) {
    await setBinding(tabId, { kind: 'favorite', id: cmd.pinId });
    await retry(() => chrome.tabs.update(tabId, { pinned: true })).catch(
      debugWarn('engine: tabs.update'),
    );
  }
  return cmd.pinId;
}

export async function openFavoriteByUrl(cmd: CommandOf<'openFavoriteByUrl'>) {
  const ctx = await loadContext(cmd.windowId);
  const favFolder = favoritesFolder(ctx.root, ctx.ids.favoritesId);
  const favs = (favFolder?.children ?? []).flatMap((n) =>
    typeof n.url === 'string' ? [{ id: n.id, url: n.url }] : [],
  );
  const match = findFavoriteUrlMatch(favs, cmd.url);
  if (match) {
    return openFavorite({ type: 'openFavorite', windowId: cmd.windowId, favoriteId: match.id });
  }
  if (isSafeNavigableUrl(cmd.url)) {
    await openTabInSpace(ctx, activeSpaceOf(ctx), cmd.url, true);
  }
  return;
}

export async function unloadFavorite(cmd: CommandOf<'unloadFavorite'>) {
  return unloadBoundTab(cmd.windowId, cmd.favoriteId);
}

export async function resetFavorite(cmd: CommandOf<'resetFavorite'>) {
  return resetBoundTab(cmd.windowId, cmd.favoriteId);
}

export async function replaceFavoriteUrl(cmd: CommandOf<'replaceFavoriteUrl'>) {
  return replaceBookmarkUrl(cmd.windowId, cmd.favoriteId);
}

export async function removeFavorite(cmd: CommandOf<'removeFavorite'>) {
  return deleteBookmarkCascade(cmd.windowId, cmd.favoriteId);
}

export async function moveFavorite(cmd: CommandOf<'moveFavorite'>) {
  const ids = await ensureRoot();
  await moveFavoriteToSlot(cmd.favoriteId, ids.favoritesId, cmd.index);
  return;
}
