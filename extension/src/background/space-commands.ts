import { moveBookmarkSafe } from './bookmark-operations';
import {
  buildEmptySpaceUrl,
  focusTab,
  isEmptySpacePageUrl,
  openTabInSpace,
} from './tab-operations';
import { groupColorForHue, nextHue, spaceMetaIdKey } from '../core/colors';
import { debugWarn } from '../shared/debug-log';
import { isSpaceFolder, tabUrl, uniqueName } from '../core/snapshot';
import type { CommandOf } from '../core/types';
import {
  activeSpaceOf,
  findSpace,
  hueOf,
  loadContext,
  spaceOfTab,
  spaceTabs,
  temporaryTabs,
  type WindowContext,
} from './context';
import { collapseOtherSpaces, groupTabs, updateSpaceGroups } from './groups';
import { retry } from './queue';
import { ensureRoot } from '../shared/root';
import {
  getLastActiveTab,
  parkTab,
  rememberActiveTab,
  setActiveSpace,
  storage,
  unparkTab,
} from '../shared/storage';
import { spaceUpdate } from '../core/space-update';

function notifyOverlayOpen(tabId: number): void {
  if (typeof chrome.tabs.sendMessage !== 'function') return;
  chrome.tabs
    .sendMessage(tabId, { arclineOverlay: 'open' })
    .catch(debugWarn('engine: tabs.sendMessage'));
  // Second delivery after a short micro-delay handles tabs that were discarded or still finishing load
  setTimeout(() => {
    chrome.tabs
      .sendMessage(tabId, { arclineOverlay: 'open' })
      .catch(debugWarn('engine: tabs.sendMessage'));
  }, 110);
}

async function selectSpace(
  ctx: WindowContext,
  spaceId: string,
  options: { open?: boolean; keepOverlayOpen?: boolean; allowEmptyPage?: boolean } = {},
): Promise<void> {
  if (!findSpace(ctx, spaceId)) return;
  const previous = activeSpaceOf(ctx);
  const activeTab = ctx.tabs.find((t) => t.active);
  if (
    activeTab?.id !== undefined &&
    previous !== spaceId &&
    spaceOfTab(ctx, activeTab) === previous
  ) {
    await rememberActiveTab(ctx.windowId, previous, activeTab.id);
  }
  await setActiveSpace(ctx.windowId, spaceId);

  const tabs = spaceTabs(ctx, spaceId);
  const remembered = await getLastActiveTab(ctx.windowId, spaceId);
  const target =
    tabs.find((t) => t.id === remembered) ?? temporaryTabs(ctx, spaceId).at(-1) ?? tabs.at(-1);

  if (target?.id !== undefined) {
    await unparkTab(ctx.windowId);
    await focusTab(target.id);
    if (options.keepOverlayOpen) {
      notifyOverlayOpen(target.id);
    }
  } else if (options.open || activeTab?.id === undefined) {
    await openTabInSpace(ctx, spaceId);
  } else {
    const settings = await storage.getSettings();
    const emptyUrl =
      options.allowEmptyPage !== false && settings.openEmptySpacePage
        ? buildEmptySpaceUrl(spaceId, Boolean(options.keepOverlayOpen))
        : null;
    if (emptyUrl) {
      // Reuse an existing empty-space color page tab if the user was already on one
      const reusableEmptyTab = ctx.tabs.find(
        (t) => t.id !== undefined && isEmptySpacePageUrl(tabUrl(t)),
      );
      if (reusableEmptyTab?.id !== undefined) {
        await unparkTab(ctx.windowId);
        await groupTabs(ctx, spaceId, [reusableEmptyTab.id]);
        await retry(() =>
          chrome.tabs.update(reusableEmptyTab.id as number, { url: emptyUrl, active: true }),
        );
      } else {
        await unparkTab(ctx.windowId);
        await openTabInSpace(ctx, spaceId, emptyUrl, true);
      }
    } else {
      await parkTab(ctx.windowId, activeTab.id);
      if (options.keepOverlayOpen && activeTab.id !== undefined) {
        notifyOverlayOpen(activeTab.id);
      }
    }
  }
  await collapseOtherSpaces(ctx, spaceId);
}

export async function switchSpace(cmd: CommandOf<'switchSpace'>) {
  return selectSpace(await loadContext(cmd.windowId), cmd.spaceId, {
    keepOverlayOpen: cmd.keepOverlayOpen,
    allowEmptyPage: true,
  });
}

export async function shiftSpace(cmd: CommandOf<'shiftSpace'>) {
  const ctx = await loadContext(cmd.windowId);
  if (ctx.spaces.length < 2) return;
  const idx = ctx.spaces.findIndex((s) => s.id === activeSpaceOf(ctx));
  const next = ctx.spaces[(idx + cmd.offset + ctx.spaces.length) % ctx.spaces.length];
  if (next) {
    return selectSpace(ctx, next.id, {
      keepOverlayOpen: cmd.keepOverlayOpen,
      allowEmptyPage: true,
    });
  }
  return;
}

export async function createSpace(cmd: CommandOf<'createSpace'>) {
  const ctx = await loadContext(cmd.windowId);
  const title = uniqueName(
    cmd.name,
    ctx.spaces.map((s) => s.title),
  );
  const hue = cmd.hue ?? nextHue(ctx.spaces.map((s) => hueOf(ctx, s.id)));
  const folder = await chrome.bookmarks.create({ parentId: ctx.ids.rootId, title });
  await storage.setSpaceMeta({
    ...ctx.spaceMeta,
    [spaceMetaIdKey(folder.id)]: { hue, icon: cmd.icon },
    [title]: { hue, icon: cmd.icon },
  });
  await selectSpace(await loadContext(cmd.windowId), folder.id, { allowEmptyPage: false });
  return folder.id;
}

export async function updateSpace(cmd: CommandOf<'updateSpace'>) {
  const lastFocused = await chrome.windows.getLastFocused();
  const winId = lastFocused.id;
  if (winId === undefined) return;
  const ctx = await loadContext(winId);
  const space = findSpace(ctx, cmd.spaceId);
  if (!space) return;
  const { nextTitle, nextMeta, updatedMeta } = spaceUpdate(
    cmd,
    space,
    ctx.spaces,
    ctx.spaceMeta,
    hueOf(ctx, cmd.spaceId),
  );
  await storage.setSpaceMeta(updatedMeta);
  if (nextTitle !== space.title) {
    await chrome.bookmarks.update(cmd.spaceId, { title: nextTitle });
  }
  await updateSpaceGroups(cmd.spaceId, {
    title: nextTitle,
    color: groupColorForHue(nextMeta.hue),
  });
  return;
}

export async function deleteSpace(cmd: CommandOf<'deleteSpace'>) {
  const ctx = await loadContext(cmd.windowId);
  const idx = ctx.spaces.findIndex((s) => s.id === cmd.spaceId);
  const doomed = ctx.spaces[idx];
  if (!doomed || ctx.spaces.length <= 1) return;
  const others = ctx.spaces.filter((s) => s.id !== cmd.spaceId);
  const fallback = others[idx] ?? others[idx - 1] ?? others[0];
  if (!fallback) return;

  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  for (const win of windows) {
    if (win.id === undefined) continue;
    const wctx = await loadContext(win.id);
    if (activeSpaceOf(wctx) === cmd.spaceId) {
      await selectSpace(wctx, fallback.id, { open: true });
    }
    const tabIds = spaceTabs(await loadContext(win.id), cmd.spaceId)
      .map((t) => t.id)
      .filter((id): id is number => id !== undefined);
    if (tabIds.length > 0) {
      await retry(() => chrome.tabs.remove(tabIds)).catch(debugWarn('engine: tabs.remove'));
    }
  }

  const meta = { ...(await storage.getSpaceMeta()) };
  delete meta[doomed.title];
  await storage.setSpaceMeta(meta);
  await chrome.bookmarks.removeTree(cmd.spaceId);
  return;
}

export async function moveSpace(cmd: CommandOf<'moveSpace'>) {
  const ids = await ensureRoot();
  const children = await chrome.bookmarks.getChildren(ids.rootId);
  const spaces = children.filter((n) => isSpaceFolder(n, ids.favoritesId));
  const target = spaces[cmd.index];
  if (!target || target.id === cmd.spaceId) return;
  await moveBookmarkSafe(cmd.spaceId, ids.rootId, target.index);
  return;
}
