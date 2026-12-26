import {
  deleteBookmarkCascade,
  moveBookmarkSafe,
  replaceBookmarkUrl,
  resetBoundTab,
  unloadBoundTab,
} from './bookmark-operations';
import { focusTab, leaveFavorites, placeTab } from './tab-operations';
import { debugWarn } from '../shared/debug-log';
import {
  findBookmark,
  isSafeNavigableUrl,
  pinsIn,
  spaceOfBookmark,
  tabUrl,
} from '../core/snapshot';
import type { CommandOf, TabInfo } from '../core/types';
import {
  activeSpaceOf,
  boundTab,
  boundTabIds,
  groupSpaceOf,
  loadContext,
  reloadRoot,
  spaceOfTab,
} from './context';
import { collapseOtherSpaces, groupTabs } from './groups';
import { retry } from './queue';
import { rememberFolderOpen, setActiveSpace, setBinding, setLastPage } from '../shared/storage';

export async function openPin(cmd: CommandOf<'openPin'>) {
  const ctx = await loadContext(cmd.windowId);
  const existing = boundTab(ctx, cmd.pinId);
  if (existing?.id !== undefined) {
    await focusTab(existing.id);
    return existing.id;
  }
  const pin = findBookmark(ctx.root, cmd.pinId);
  const spaceId = spaceOfBookmark(ctx.root, ctx.ids.favoritesId, cmd.pinId);
  if (!isSafeNavigableUrl(pin?.url) || !spaceId) return;
  const tab = await chrome.tabs.create({
    windowId: cmd.windowId,
    url: pin.url,
    active: true,
  });
  ctx.tabs.push(tab as TabInfo);
  if (tab.id !== undefined) {
    await setBinding(tab.id, { kind: 'pin', id: pin.id });
    await setLastPage(pin.id, pin.url);
    await groupTabs(ctx, spaceId, [tab.id]);
  }
  if (spaceId !== activeSpaceOf(ctx)) {
    await setActiveSpace(ctx.windowId, spaceId);
    await collapseOtherSpaces(ctx, spaceId);
  }
  return tab.id;
}

export async function unloadPin(cmd: CommandOf<'unloadPin'>) {
  return unloadBoundTab(cmd.windowId, cmd.pinId);
}

export async function resetPin(cmd: CommandOf<'resetPin'>) {
  return resetBoundTab(cmd.windowId, cmd.pinId);
}

export async function replacePinUrl(cmd: CommandOf<'replacePinUrl'>) {
  return replaceBookmarkUrl(cmd.windowId, cmd.pinId);
}

export async function pinTab(cmd: CommandOf<'pinTab'>) {
  const ctx = await loadContext(cmd.windowId);
  const tab = ctx.tabs.find((t) => t.id === cmd.tabId);
  const url = tab && tabUrl(tab);
  if (!tab || !isSafeNavigableUrl(url)) return;
  await leaveFavorites(ctx, tab);
  const created = await chrome.bookmarks.create({
    parentId: cmd.parentId,
    index: cmd.index,
    title: tab.title || url,
    url,
  });
  await setBinding(cmd.tabId, { kind: 'pin', id: created.id });
  await setLastPage(created.id, url);
  await reloadRoot(ctx);
  const spaceId = spaceOfBookmark(ctx.root, ctx.ids.favoritesId, created.id);
  const groupSpace = groupSpaceOf(ctx, tab.groupId);
  if (spaceId && spaceId !== groupSpace) {
    await groupTabs(ctx, spaceId, [cmd.tabId]);
  }
  return created.id;
}

export async function unpin(cmd: CommandOf<'unpin'>) {
  const ctx = await loadContext(cmd.windowId);
  const pin = findBookmark(ctx.root, cmd.pinId);
  if (!isSafeNavigableUrl(pin?.url)) return;
  let tabId = boundTab(ctx, cmd.pinId)?.id;
  if (tabId === undefined) {
    const tab = await chrome.tabs.create({
      windowId: cmd.windowId,
      url: pin.url,
      active: false,
    });
    ctx.tabs.push(tab as TabInfo);
    tabId = tab.id;
  }
  for (const id of boundTabIds(ctx, cmd.pinId)) {
    await setBinding(id, undefined);
  }
  await chrome.bookmarks.remove(cmd.pinId);
  await reloadRoot(ctx);
  if (tabId !== undefined) {
    await placeTab(ctx, tabId, cmd.spaceId, cmd.index);
  }
  return;
}

export async function togglePin(cmd: CommandOf<'togglePin'>) {
  const ctx = await loadContext(cmd.windowId);
  const binding = ctx.bindings[cmd.tabId];
  if (binding?.kind === 'favorite') {
    return deleteBookmarkCascade(cmd.windowId, binding.id);
  }
  const pinSpace =
    binding?.kind === 'pin'
      ? spaceOfBookmark(ctx.root, ctx.ids.favoritesId, binding.id)
      : undefined;
  if (binding?.kind === 'pin' && pinSpace) {
    return unpin({ type: 'unpin', windowId: cmd.windowId, pinId: binding.id, spaceId: pinSpace });
  }
  const tab = ctx.tabs.find((t) => t.id === cmd.tabId);
  const spaceId = (tab && spaceOfTab(ctx, tab)) || activeSpaceOf(ctx);
  return pinTab({ type: 'pinTab', windowId: cmd.windowId, tabId: cmd.tabId, parentId: spaceId });
}

export async function createFolder(cmd: CommandOf<'createFolder'>) {
  const folder = await chrome.bookmarks.create({
    parentId: cmd.parentId,
    index: cmd.index,
    title: cmd.title.trim() || 'New Folder',
  });
  await rememberFolderOpen(folder.id);
  return folder.id;
}

export async function openFolderPins(cmd: CommandOf<'openFolderPins'>) {
  const ctx = await loadContext(cmd.windowId);
  const folder = findBookmark(ctx.root, cmd.folderId);
  const spaceId = spaceOfBookmark(ctx.root, ctx.ids.favoritesId, cmd.folderId);
  if (!folder || !spaceId) return 0;
  const folderPins = pinsIn(folder);
  let opened = 0;
  const createdIds: number[] = [];
  for (const pin of folderPins) {
    if (!isSafeNavigableUrl(pin.url) || boundTab(ctx, pin.id)) continue;
    const tab = await chrome.tabs.create({
      windowId: cmd.windowId,
      url: pin.url,
      active: false,
    });
    ctx.tabs.push(tab as TabInfo);
    if (tab.id !== undefined) {
      await setBinding(tab.id, { kind: 'pin', id: pin.id });
      await setLastPage(pin.id, pin.url);
      createdIds.push(tab.id);
      opened += 1;
    }
  }
  if (createdIds.length > 0) {
    await groupTabs(ctx, spaceId, createdIds);
  }
  return opened;
}

export async function renameBookmark(cmd: CommandOf<'renameBookmark'>) {
  const title = cmd.title.trim();
  if (!title) return;
  await chrome.bookmarks.update(cmd.id, { title });
  return;
}

export async function deleteBookmark(cmd: CommandOf<'deleteBookmark'>) {
  return deleteBookmarkCascade(cmd.windowId, cmd.id);
}

export async function moveNode(cmd: CommandOf<'moveNode'>) {
  const ctx = await loadContext(cmd.windowId);
  if (cmd.id === cmd.parentId) return;
  const movingNode = findBookmark(ctx.root, cmd.id);
  if (!movingNode) return;
  // Prevent moving a folder into one of its own descendants
  if (findBookmark(movingNode, cmd.parentId)) return;

  await moveBookmarkSafe(cmd.id, cmd.parentId, cmd.index);
  await reloadRoot(ctx);

  const targetIsFavorites = cmd.parentId === ctx.ids.favoritesId;
  const targetSpaceId = spaceOfBookmark(ctx.root, ctx.ids.favoritesId, cmd.id);
  const affectedPins = pinsIn(movingNode);
  for (const pin of affectedPins) {
    for (const tabId of boundTabIds(ctx, pin.id)) {
      if (targetIsFavorites) {
        await setBinding(tabId, { kind: 'favorite', id: pin.id });
        await retry(() => chrome.tabs.update(tabId, { pinned: true })).catch(
          debugWarn('engine: tabs.update'),
        );
      } else if (targetSpaceId) {
        const tab = ctx.tabs.find((t) => t.id === tabId);
        if (tab?.pinned) {
          await retry(() => chrome.tabs.update(tabId, { pinned: false })).catch(() => undefined);
        }
        await setBinding(tabId, { kind: 'pin', id: pin.id });
        await groupTabs(ctx, targetSpaceId, [tabId]);
      }
    }
  }
  return;
}
