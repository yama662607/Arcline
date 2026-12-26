import { debugFallback } from '../shared/debug-log';
import { findFavoriteUrlMatch } from '../core/shortcut-keys';
import { findBookmark, isSafeNavigableUrl } from '../core/snapshot';
import type { BookmarkNode } from '../core/types';
import type { Engine } from './engine';
import { ensureRoot, loadRoot } from '../shared/root';
import {
  resolveNormalWindowId,
  resolveSpaceByIdOrName,
  toTreeDto,
  resolveNodePath,
  summarizeTree,
} from './bridge-context';
import { renameBookmark } from './pin-commands';

async function getProtectedRootIds(): Promise<Set<string>> {
  // Root IDs are resolved from the live tree below. Do not hardcode '1'/'2'/'3':
  // Brave can assign low IDs to ordinary folders (e.g. a Bookmarks Bar child with id "2").
  const protectedIds = new Set<string>(['0']);
  const [{ ids }, tree] = await Promise.all([loadRoot(), chrome.bookmarks.getTree()]);
  protectedIds.add(ids.rootId);
  protectedIds.add(ids.favoritesId);
  for (const top of tree) {
    protectedIds.add(top.id);
    for (const child of top.children ?? []) {
      protectedIds.add(child.id);
    }
  }
  return protectedIds;
}

function classifyTopRootKey(
  node: chrome.bookmarks.BookmarkTreeNode,
  index: number,
): 'bar' | 'other' | 'mobile' {
  const ft = (node as { folderType?: string }).folderType;
  if (ft === 'bookmarks-bar') return 'bar';
  if (ft === 'other') return 'other';
  if (ft === 'mobile') return 'mobile';
  if (index === 0) return 'bar';
  if (index === 1) return 'other';
  return 'mobile';
}

async function deleteAnyBookmark(opts: {
  engine: Engine;
  id: string;
  expectFolder: boolean;
  recursive: boolean;
  dryRun: boolean;
}): Promise<Record<string, unknown>> {
  const { engine, id, expectFolder, recursive, dryRun } = opts;
  if (!id) throw new Error('id is required.');
  const protectedIds = await getProtectedRootIds();
  if (protectedIds.has(id)) {
    throw new Error(
      `Cannot delete protected root folder "${id}" (Bookmarks Bar, Other Bookmarks, Mobile Bookmarks, Arcline root, or Favorites).`,
    );
  }
  const [sub] = await chrome.bookmarks
    .getSubTree(id)
    .catch(
      debugFallback('bridge: bookmarks.getSubTree', [] as chrome.bookmarks.BookmarkTreeNode[]),
    );
  if (!sub) {
    throw new Error(`${expectFolder ? 'Folder' : 'Bookmark'} not found: "${id}"`);
  }
  const isFolder = typeof sub.url !== 'string';
  if (expectFolder && !isFolder) {
    throw new Error(`Bookmark "${id}" is a pin, not a folder. Use pin delete instead.`);
  }
  const { root } = await loadRoot();
  const inArclineRoot = Boolean(findBookmark(root, id));
  const counts = isFolder ? summarizeTree(sub as BookmarkNode) : { pins: 1, folders: 0 };
  const nodePath = await resolveNodePath(id);
  const requiresRecursive = isFolder && (counts.pins > 0 || counts.folders > 0);
  if (dryRun) {
    return {
      dryRun: true,
      id,
      kind: isFolder ? 'folder' : 'pin',
      title: sub.title,
      ...(sub.url ? { url: sub.url } : {}),
      path: nodePath,
      inArclineRoot,
      ...counts,
      requiresRecursive,
      wouldSucceed: !requiresRecursive || recursive,
      ...(requiresRecursive && !recursive
        ? {
            hint: `Folder "${sub.title}" (${id}) is not empty (${counts.pins} pins, ${counts.folders} folders); pass --recursive to delete it and all contents.`,
          }
        : {}),
    };
  }
  if (requiresRecursive && !recursive) {
    throw new Error(
      `Folder "${sub.title}" (${id}) is not empty (${counts.pins} pins, ${counts.folders} folders). Pass --recursive to delete it and all contents, or --dry-run to preview.`,
    );
  }
  if (inArclineRoot) {
    const windowId = await resolveNormalWindowId();
    await engine.run({ type: 'deleteBookmark', windowId, id });
  } else if (isFolder) {
    await chrome.bookmarks.removeTree(id);
  } else {
    await chrome.bookmarks.remove(id);
  }
  // Verify deletion actually succeeded — never report deleted:true if the node still exists!
  const [remaining] = await chrome.bookmarks
    .getSubTree(id)
    .catch(
      debugFallback(
        'bridge: bookmarks.getSubTree remaining',
        [] as chrome.bookmarks.BookmarkTreeNode[],
      ),
    );
  if (remaining) {
    throw new Error(`Failed to delete bookmark "${id}" ("${sub.title}"); node still exists.`);
  }
  return {
    deleted: true,
    id,
    kind: isFolder ? 'folder' : 'pin',
    title: sub.title,
    path: nodePath,
    inArclineRoot,
    ...counts,
  };
}

async function ensureFolderPath(spaceNode: BookmarkNode, folderPath?: string): Promise<string> {
  if (!folderPath?.trim()) return spaceNode.id;
  const parts = folderPath
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  let parentId = spaceNode.id;
  for (const part of parts) {
    const children = await chrome.bookmarks.getChildren(parentId);
    const existing = children.find((c) => c.url === undefined && c.title === part);
    if (existing) {
      parentId = existing.id;
    } else {
      const created = await chrome.bookmarks.create({ parentId, title: part });
      parentId = created.id;
    }
  }
  return parentId;
}

function moveTarget(params: Record<string, unknown>) {
  const id = typeof params.id === 'string' ? params.id.trim() : '';
  const spaceRef = typeof params.space === 'string' ? params.space : '';
  const folder = typeof params.folder === 'string' ? params.folder : undefined;
  const index =
    typeof params.index === 'number' && Number.isInteger(params.index) && params.index >= 0
      ? params.index
      : undefined;
  if (!id || !spaceRef) throw new Error('id and space are required.');

  return { id, spaceRef, folder, index };
}

export async function addPin(params: Record<string, unknown>) {
  const spaceRef = typeof params.space === 'string' ? params.space : '';
  const url = typeof params.url === 'string' ? params.url.trim() : '';
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  const folder = typeof params.folder === 'string' ? params.folder : undefined;
  if (!isSafeNavigableUrl(url)) throw new Error('A safe http(s) URL is required.');
  const space = await resolveSpaceByIdOrName(spaceRef);
  const parentId = await ensureFolderPath(space, folder);
  const created = await chrome.bookmarks.create({
    parentId,
    title: title || url,
    url,
  });
  return {
    id: created.id,
    title: created.title,
    url: created.url,
    space: space.title,
    folder: folder ?? null,
  };
}

export async function renamePin(engine: Engine, params: Record<string, unknown>) {
  const id = typeof params.id === 'string' ? params.id.trim() : '';
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  if (!id || !title) throw new Error('id and title are required.');
  await engine.run({ type: 'renameBookmark', id, title });
  return { id, title };
}

export async function movePin(engine: Engine, params: Record<string, unknown>) {
  const { id, spaceRef, folder, index } = moveTarget(params);
  const space = await resolveSpaceByIdOrName(spaceRef);
  const parentId = await ensureFolderPath(space, folder);
  const windowId = await resolveNormalWindowId();
  await engine.run({ type: 'moveNode', windowId, id, parentId, index });
  return { id, space: space.title, parentId, folder: folder ?? null };
}

export async function deleteBookmark(
  engine: Engine,
  params: Record<string, unknown>,
  expectFolder: boolean,
) {
  const id = typeof params.id === 'string' ? params.id.trim() : '';
  return deleteAnyBookmark({
    engine,
    id,
    expectFolder,
    recursive: Boolean(params.recursive),
    dryRun: Boolean(params.dryRun),
  });
}

export async function createFolder(params: Record<string, unknown>) {
  const spaceRef = typeof params.space === 'string' ? params.space : '';
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  const parent = typeof params.parent === 'string' ? params.parent : undefined;
  if (!spaceRef || !title) throw new Error('space and title are required.');
  const space = await resolveSpaceByIdOrName(spaceRef);
  const parentId = await ensureFolderPath(space, parent);
  const created = await chrome.bookmarks.create({ parentId, title });
  return { id: created.id, title: created.title, space: space.title, parent: parent ?? null };
}

export async function renameFolder(params: Record<string, unknown>) {
  const id = typeof params.id === 'string' ? params.id.trim() : '';
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  if (!id || !title) throw new Error('id and title are required.');
  const protectedIds = await getProtectedRootIds();
  if (protectedIds.has(id)) {
    throw new Error(`Cannot rename protected root folder "${id}".`);
  }
  const [node] = await chrome.bookmarks
    .get(id)
    .catch(debugFallback('bridge: bookmarks.get', [] as chrome.bookmarks.BookmarkTreeNode[]));
  if (!node) throw new Error(`Folder not found: "${id}"`);
  if (typeof node.url === 'string') {
    throw new Error(`Bookmark "${id}" is a pin, not a folder. Use pin rename instead.`);
  }
  // Share the Engine operation without changing the ordering of this direct browser write.
  await renameBookmark({ type: 'renameBookmark', id, title });
  return { id, previousTitle: node.title, title };
}

export async function bookmarkTree(params: Record<string, unknown>) {
  const rootFilter = typeof params.root === 'string' ? params.root.trim().toLowerCase() : '';
  const tree = await chrome.bookmarks.getTree();
  const topChildren = tree[0]?.children ?? [];
  const roots = topChildren
    .map((node, index) => {
      const key = classifyTopRootKey(node, index);
      const counts = summarizeTree(node as BookmarkNode);
      return {
        key,
        id: node.id,
        title: node.title || key,
        ...counts,
        nodes: toTreeDto(node.children as BookmarkNode[] | undefined),
      };
    })
    .filter((r) => !rootFilter || rootFilter === 'all' || r.key === rootFilter);
  return { roots };
}

export async function moveBookmarks(params: Record<string, unknown>) {
  const { id, spaceRef, folder, index } = moveTarget(params);
  const protectedIds = await getProtectedRootIds();
  if (protectedIds.has(id)) {
    throw new Error(`Cannot move protected root folder "${id}".`);
  }
  const [node] = await chrome.bookmarks
    .get(id)
    .catch(debugFallback('bridge: bookmarks.get', [] as chrome.bookmarks.BookmarkTreeNode[]));
  if (!node) throw new Error(`Bookmark not found: "${id}"`);
  const space = await resolveSpaceByIdOrName(spaceRef);
  const parentId = await ensureFolderPath(space, folder);
  await chrome.bookmarks.move(id, { parentId, ...(index !== undefined ? { index } : {}) });
  return {
    moved: true,
    id,
    title: node.title,
    kind: typeof node.url === 'string' ? 'pin' : 'folder',
    space: space.title,
    parentId,
    folder: folder ?? null,
  };
}

export async function addFavorite(engine: Engine, params: Record<string, unknown>) {
  const url = typeof params.url === 'string' ? params.url.trim() : '';
  const title = typeof params.title === 'string' ? params.title.trim() : '';
  if (!isSafeNavigableUrl(url)) throw new Error('A safe http(s) URL is required.');
  const id = await engine.run({ type: 'addUrlFavorite', url, title: title || url });
  return { id, title: title || url, url };
}

export async function deleteFavorite(engine: Engine, params: Record<string, unknown>) {
  const favId = typeof params.id === 'string' ? params.id.trim() : '';
  const favUrl = typeof params.url === 'string' ? params.url.trim() : '';
  const { favoritesId } = await ensureRoot();
  const children = await chrome.bookmarks.getChildren(favoritesId);
  let targetId = favId;
  if (!targetId && favUrl) {
    const list = children.flatMap((c) =>
      typeof c.url === 'string' ? [{ id: c.id, url: c.url }] : [],
    );
    targetId = findFavoriteUrlMatch(list, favUrl)?.id ?? '';
  }
  if (!targetId) throw new Error('Favorite not found.');
  const windowId = await resolveNormalWindowId();
  await engine.run({ type: 'removeFavorite', windowId, favoriteId: targetId });
  return { deleted: true, id: targetId };
}
