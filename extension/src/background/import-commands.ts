import { resolveSpaceMeta, spaceMetaIdKey } from '../core/colors';
import { debugFallback } from '../shared/debug-log';
import { isSafeNavigableUrl } from '../core/snapshot';
import type { CommandOf, ImportedNode } from '../core/types';
import { loadContext } from './context';
import { reconcile } from './reconcile';
import { storage } from '../shared/storage';

async function importNodesRecursive(parentId: string, nodes: ImportedNode[]): Promise<void> {
  const existingChildren = await chrome.bookmarks
    .getChildren(parentId)
    .catch(
      debugFallback('engine: bookmarks.getChildren', [] as chrome.bookmarks.BookmarkTreeNode[]),
    );
  const existingUrls = new Set(
    existingChildren
      .map((c) => c.url?.trim())
      .filter((u): u is string => typeof u === 'string' && u.length > 0),
  );
  const existingFoldersByTitle = new Map<string, string>();
  for (const child of existingChildren) {
    if (child.url === undefined && !existingFoldersByTitle.has(child.title)) {
      existingFoldersByTitle.set(child.title, child.id);
    }
  }

  for (const node of nodes) {
    if (node.kind === 'pin') {
      if (!isSafeNavigableUrl(node.url)) continue;
      const safeUrl = node.url.trim();
      if (existingUrls.has(safeUrl)) continue;
      existingUrls.add(safeUrl);
      await chrome.bookmarks.create({ parentId, title: node.title, url: safeUrl });
    } else {
      const existingFolderId = existingFoldersByTitle.get(node.title);
      if (existingFolderId) {
        await importNodesRecursive(existingFolderId, node.children);
      } else {
        const folder = await chrome.bookmarks.create({ parentId, title: node.title });
        existingFoldersByTitle.set(node.title, folder.id);
        await importNodesRecursive(folder.id, node.children);
      }
    }
  }
}

export async function importArc(cmd: CommandOf<'importArc'>) {
  const ctx = await loadContext(cmd.windowId);
  // 1. Import Favorites (avoiding exact URL duplicates already in Favorites)
  const existingFavs = await chrome.bookmarks.getChildren(ctx.ids.favoritesId);
  const existingFavUrls = new Set(existingFavs.map((f) => f.url).filter(Boolean));
  for (const fav of cmd.data.favorites) {
    if (!isSafeNavigableUrl(fav.url)) continue;
    const safeUrl = fav.url.trim();
    if (existingFavUrls.has(safeUrl)) continue;
    existingFavUrls.add(safeUrl);
    await chrome.bookmarks.create({
      parentId: ctx.ids.favoritesId,
      title: fav.title,
      url: safeUrl,
    });
  }

  // 2. Import Spaces idempotently (merging into existing Space with matching name, else creating)
  const nextMeta = { ...ctx.spaceMeta };
  const existingByName = new Map<string, string>();
  for (const s of ctx.spaces) {
    if (!existingByName.has(s.title)) existingByName.set(s.title, s.id);
  }

  for (const sp of cmd.data.spaces) {
    let targetSpaceId = existingByName.get(sp.name);
    if (!targetSpaceId) {
      const created = await chrome.bookmarks.create({
        parentId: ctx.ids.rootId,
        title: sp.name,
      });
      targetSpaceId = created.id;
      existingByName.set(sp.name, targetSpaceId);
    }
    if (sp.hue !== undefined || sp.icon !== undefined || sp.theme !== undefined) {
      const existingMeta = resolveSpaceMeta(nextMeta, sp.name, targetSpaceId);
      const mergedMeta = {
        hue: sp.hue ?? existingMeta?.hue ?? 235,
        icon: sp.icon ?? existingMeta?.icon,
        theme: sp.theme ?? existingMeta?.theme,
      };
      nextMeta[spaceMetaIdKey(targetSpaceId)] = mergedMeta;
      nextMeta[sp.name] = mergedMeta;
    }
    await importNodesRecursive(targetSpaceId, sp.pinned);
  }

  await storage.setSpaceMeta(nextMeta);
  await reconcile(cmd.windowId, { recover: true });
  return { ok: true };
}
