import { resolveSpaceMeta, spaceHue } from '../core/colors';
import { SITE_SEARCHES } from '../core/command-bar';
import { debugFallback, debugWarn } from '../core/debug-log';
import { sanitizeCustomSiteSearch } from '../core/settings';
import { findFavoriteUrlMatch } from '../core/shortcut-keys';
import { findBookmark, isSafeNavigableUrl, spaceFolders } from '../core/snapshot';
import type { BookmarkNode, CustomSiteSearch } from '../core/types';
import type { Engine } from './engine';
import { ensureRoot, loadRoot } from '../shared/root';
import { storage } from '../shared/storage';

const NATIVE_HOST_NAME = 'com.arcline.bridge';

interface BridgeRequest {
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

interface BridgeResponse {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

async function resolveNormalWindowId(): Promise<number> {
  const win = await chrome.windows
    .getLastFocused({ windowTypes: ['normal'] })
    .catch(debugWarn('bridge: windows.getLastFocused'));
  if (win?.id !== undefined) return win.id;
  const all = await chrome.windows
    .getAll({ windowTypes: ['normal'] })
    .catch(debugFallback('bridge: windows.getAll', [] as chrome.windows.Window[]));
  if (all[0]?.id !== undefined) return all[0].id;
  throw new Error('No normal browser window is open.');
}

async function resolveSpaceByIdOrName(spaceRef: string): Promise<BookmarkNode> {
  const trimmed = spaceRef.trim();
  if (!trimmed) throw new Error('Space name or ID is required.');
  const { ids, root } = await loadRoot();
  const spaces = spaceFolders(root, ids.favoritesId);
  const byId = spaces.find((s) => s.id === trimmed);
  if (byId) return byId;
  const byName = spaces.filter((s) => s.title === trimmed);
  if (byName.length === 1 && byName[0]) return byName[0];
  if (byName.length > 1) {
    const candidateIds = byName.map((s) => s.id).join(', ');
    throw new Error(
      `Multiple Spaces named "${trimmed}" (candidate IDs: ${candidateIds}); specify the Space ID instead.`,
    );
  }
  throw new Error(`Space not found: "${trimmed}"`);
}

interface TreeNodeDto {
  id: string;
  kind: 'pin' | 'folder';
  title: string;
  url?: string;
  children?: TreeNodeDto[];
}

function toTreeDto(nodes: BookmarkNode[] | undefined): TreeNodeDto[] {
  const out: TreeNodeDto[] = [];
  for (const node of nodes ?? []) {
    if (typeof node.url === 'string') {
      out.push({ id: node.id, kind: 'pin', title: node.title || node.url, url: node.url });
    } else {
      out.push({
        id: node.id,
        kind: 'folder',
        title: node.title || '',
        children: toTreeDto(node.children),
      });
    }
  }
  return out;
}

async function resolveNodePath(id: string): Promise<string[]> {
  const parts: string[] = [];
  let cursor: string | undefined = id;
  let guard = 0;
  while (cursor && guard < 32) {
    guard += 1;
    const nodes: chrome.bookmarks.BookmarkTreeNode[] = await chrome.bookmarks
      .get(cursor)
      .catch(debugFallback('bridge: bookmarks.get', [] as chrome.bookmarks.BookmarkTreeNode[]));
    const node = nodes[0];
    if (!node) break;
    if (node.title) parts.unshift(node.title);
    cursor = node.parentId;
  }
  return parts;
}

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

function summarizeTree(node: BookmarkNode): { pins: number; folders: number } {
  let pins = 0;
  let folders = 0;
  const walk = (children: BookmarkNode[] | undefined) => {
    for (const c of children ?? []) {
      if (c.url) pins += 1;
      else {
        folders += 1;
        walk(c.children);
      }
    }
  };
  walk(node.children);
  return { pins, folders };
}

async function handleBridgeMethod(
  engine: Engine,
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'ping': {
      const { ids, root } = await loadRoot();
      const spaces = spaceFolders(root, ids.favoritesId);
      return {
        extensionId: chrome.runtime.id,
        version: chrome.runtime.getManifest().version,
        spacesCount: spaces.length,
      };
    }

    case 'spaces.list': {
      const [{ ids, root }, spaceMeta] = await Promise.all([loadRoot(), storage.getSpaceMeta()]);
      const favFolder = (root.children ?? []).find((c) => c.id === ids.favoritesId);
      const favorites = (favFolder?.children ?? [])
        .filter((c): c is BookmarkNode & { url: string } => typeof c.url === 'string')
        .map((c) => ({ id: c.id, title: c.title, url: c.url }));
      const spaces = spaceFolders(root, ids.favoritesId).map((s, idx) => {
        const counts = summarizeTree(s);
        const meta = resolveSpaceMeta(spaceMeta, s.title, s.id);
        return {
          id: s.id,
          name: s.title,
          hue: spaceHue(spaceMeta, s.title, idx, s.id),
          customHue: meta?.hue ?? null,
          icon: meta?.icon ?? null,
          hasCustomTheme: Boolean(
            meta && (meta.hue !== undefined || meta.icon !== undefined || meta.theme !== undefined),
          ),
          pins: counts.pins,
          folders: counts.folders,
        };
      });
      return { favorites, spaces };
    }

    case 'space.create': {
      const name = typeof params.name === 'string' ? params.name.trim() : '';
      if (!name) throw new Error('name is required.');
      const hue =
        typeof params.hue === 'number' && Number.isFinite(params.hue) ? params.hue : undefined;
      const icon =
        typeof params.icon === 'string' && params.icon.trim() ? params.icon.trim() : undefined;
      const windowId = await resolveNormalWindowId();
      const id = await engine.run({ type: 'createSpace', windowId, name, hue, icon });
      return { id, name };
    }

    case 'space.rename': {
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const name = typeof params.name === 'string' ? params.name.trim() : '';
      if (!name) throw new Error('name is required.');
      const space = await resolveSpaceByIdOrName(spaceRef);
      await engine.run({ type: 'updateSpace', spaceId: space.id, name });
      return { id: space.id, previousName: space.title, name };
    }

    case 'space.tree': {
      const spaceRef = typeof params.space === 'string' ? params.space.trim() : '';
      if (spaceRef) {
        const space = await resolveSpaceByIdOrName(spaceRef);
        const counts = summarizeTree(space);
        return {
          space: { id: space.id, name: space.title, ...counts },
          nodes: toTreeDto(space.children),
        };
      }
      const { ids, root } = await loadRoot();
      const favFolder = (root.children ?? []).find((c) => c.id === ids.favoritesId);
      return {
        favorites: toTreeDto(favFolder?.children),
        spaces: spaceFolders(root, ids.favoritesId).map((s) => ({
          id: s.id,
          name: s.title,
          ...summarizeTree(s),
          nodes: toTreeDto(s.children),
        })),
      };
    }

    case 'space.theme': {
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const space = await resolveSpaceByIdOrName(spaceRef);
      const hue =
        typeof params.hue === 'number' && Number.isFinite(params.hue) ? params.hue : undefined;
      const icon = typeof params.icon === 'string' ? params.icon : undefined;
      await engine.run({ type: 'updateSpace', spaceId: space.id, hue, icon });
      return {
        id: space.id,
        name: space.title,
        ...(hue !== undefined ? { hue } : {}),
        ...(icon !== undefined ? { icon } : {}),
      };
    }

    case 'space.delete': {
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const dryRun = Boolean(params.dryRun);
      const space = await resolveSpaceByIdOrName(spaceRef);
      const counts = summarizeTree(space);
      if (dryRun) {
        return {
          dryRun: true,
          id: space.id,
          name: space.title,
          path: await resolveNodePath(space.id),
          ...counts,
        };
      }
      const windowId = await resolveNormalWindowId();
      await engine.run({ type: 'deleteSpace', windowId, spaceId: space.id });
      return { deleted: true, id: space.id, name: space.title, ...counts };
    }

    case 'pin.add': {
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

    case 'pin.rename': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      const title = typeof params.title === 'string' ? params.title.trim() : '';
      if (!id || !title) throw new Error('id and title are required.');
      await engine.run({ type: 'renameBookmark', id, title });
      return { id, title };
    }

    case 'pin.move': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const folder = typeof params.folder === 'string' ? params.folder : undefined;
      const index =
        typeof params.index === 'number' && Number.isInteger(params.index) && params.index >= 0
          ? params.index
          : undefined;
      if (!id || !spaceRef) throw new Error('id and space are required.');
      const space = await resolveSpaceByIdOrName(spaceRef);
      const parentId = await ensureFolderPath(space, folder);
      const windowId = await resolveNormalWindowId();
      await engine.run({ type: 'moveNode', windowId, id, parentId, index });
      return { id, space: space.title, parentId, folder: folder ?? null };
    }

    case 'pin.delete': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      return deleteAnyBookmark({
        engine,
        id,
        expectFolder: false,
        recursive: Boolean(params.recursive),
        dryRun: Boolean(params.dryRun),
      });
    }

    case 'folder.create': {
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const title = typeof params.title === 'string' ? params.title.trim() : '';
      const parent = typeof params.parent === 'string' ? params.parent : undefined;
      if (!spaceRef || !title) throw new Error('space and title are required.');
      const space = await resolveSpaceByIdOrName(spaceRef);
      const parentId = await ensureFolderPath(space, parent);
      const created = await chrome.bookmarks.create({ parentId, title });
      return { id: created.id, title: created.title, space: space.title, parent: parent ?? null };
    }

    case 'folder.rename': {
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
      await chrome.bookmarks.update(id, { title });
      return { id, previousTitle: node.title, title };
    }

    case 'folder.delete': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      return deleteAnyBookmark({
        engine,
        id,
        expectFolder: true,
        recursive: Boolean(params.recursive),
        dryRun: Boolean(params.dryRun),
      });
    }

    case 'bookmarks.tree': {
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

    case 'bookmarks.delete': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      return deleteAnyBookmark({
        engine,
        id,
        expectFolder: false,
        recursive: Boolean(params.recursive),
        dryRun: Boolean(params.dryRun),
      });
    }

    case 'bookmarks.move': {
      const id = typeof params.id === 'string' ? params.id.trim() : '';
      const spaceRef = typeof params.space === 'string' ? params.space : '';
      const folder = typeof params.folder === 'string' ? params.folder : undefined;
      const index =
        typeof params.index === 'number' && Number.isInteger(params.index) && params.index >= 0
          ? params.index
          : undefined;
      if (!id || !spaceRef) throw new Error('id and space are required.');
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

    case 'favorite.add': {
      const url = typeof params.url === 'string' ? params.url.trim() : '';
      const title = typeof params.title === 'string' ? params.title.trim() : '';
      if (!isSafeNavigableUrl(url)) throw new Error('A safe http(s) URL is required.');
      const id = await engine.run({ type: 'addUrlFavorite', url, title: title || url });
      return { id, title: title || url, url };
    }

    case 'favorite.delete': {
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

    case 'siteSearch.list': {
      const settings = await storage.getSettings();
      const disabled = new Set(settings.disabledSiteSearchIds);
      const customByPrefix = new Map<string, CustomSiteSearch>();
      for (const c of settings.customSiteSearches) {
        customByPrefix.set(c.prefix.toLowerCase(), c);
      }
      const builtIn = SITE_SEARCHES.map((s) => ({
        id: s.id,
        prefix: s.prefix,
        label: s.label,
        urlTemplate: s.urlTemplate,
        accent: s.accent,
        builtIn: true,
        enabled: !disabled.has(s.id),
        overriddenByCustom: customByPrefix.has(s.prefix.toLowerCase()),
      }));
      const custom = settings.customSiteSearches.map((c) => ({
        id: c.id,
        prefix: c.prefix,
        label: c.label,
        urlTemplate: c.urlTemplate,
        accent: c.accent ?? '#6366f1',
        builtIn: false,
        enabled: !disabled.has(c.id),
      }));
      return { builtIn, custom, disabledSiteSearchIds: settings.disabledSiteSearchIds };
    }

    case 'siteSearch.add': {
      const settings = await storage.getSettings();
      const rawPrefix = typeof params.prefix === 'string' ? params.prefix.trim().toLowerCase() : '';
      const cleaned = sanitizeCustomSiteSearch({
        id: `custom:${rawPrefix}`,
        prefix: rawPrefix,
        label: params.label,
        urlTemplate: params.urlTemplate ?? params.url,
        accent: params.accent,
      });
      if (!cleaned) {
        throw new Error(
          'Invalid site search: prefix (a-z/0-9), label, and http(s) URL with %s are required.',
        );
      }
      const rest = settings.customSiteSearches.filter(
        (c) => c.prefix.toLowerCase() !== cleaned.prefix.toLowerCase(),
      );
      await storage.setSettings({
        ...settings,
        customSiteSearches: [...rest, cleaned],
      });
      return cleaned;
    }

    case 'siteSearch.edit': {
      const settings = await storage.getSettings();
      const targetPrefix =
        typeof params.prefix === 'string' ? params.prefix.trim().toLowerCase() : '';
      const existing = settings.customSiteSearches.find(
        (c) => c.prefix.toLowerCase() === targetPrefix || c.id === targetPrefix,
      );
      const builtIn = SITE_SEARCHES.find(
        (s) => s.prefix.toLowerCase() === targetPrefix || s.id === targetPrefix,
      );
      const base = existing ?? builtIn;
      if (!base) throw new Error(`Site search not found: "${targetPrefix}"`);
      const nextPrefix =
        typeof params.newPrefix === 'string' && params.newPrefix.trim()
          ? params.newPrefix.trim().toLowerCase()
          : base.prefix;
      const cleaned = sanitizeCustomSiteSearch({
        id: existing?.id ?? `custom:${nextPrefix}`,
        prefix: nextPrefix,
        label: typeof params.label === 'string' && params.label.trim() ? params.label : base.label,
        urlTemplate:
          typeof params.urlTemplate === 'string' && params.urlTemplate.trim()
            ? params.urlTemplate
            : typeof params.url === 'string' && params.url.trim()
              ? params.url
              : base.urlTemplate,
        accent:
          typeof params.accent === 'string' && params.accent.trim() ? params.accent : base.accent,
      });
      if (!cleaned) throw new Error('Invalid updated site search fields.');
      const rest = settings.customSiteSearches.filter(
        (c) =>
          c.id !== existing?.id &&
          c.prefix.toLowerCase() !== targetPrefix &&
          c.prefix.toLowerCase() !== cleaned.prefix.toLowerCase(),
      );
      await storage.setSettings({
        ...settings,
        customSiteSearches: [...rest, cleaned],
      });
      return cleaned;
    }

    case 'siteSearch.delete': {
      const settings = await storage.getSettings();
      const target =
        typeof params.prefix === 'string'
          ? params.prefix.trim().toLowerCase()
          : typeof params.id === 'string'
            ? params.id.trim().toLowerCase()
            : '';
      const match = settings.customSiteSearches.find(
        (c) => c.prefix.toLowerCase() === target || c.id.toLowerCase() === target,
      );
      if (!match) throw new Error(`Custom site search not found: "${target}"`);
      await storage.setSettings({
        ...settings,
        customSiteSearches: settings.customSiteSearches.filter((c) => c.id !== match.id),
        disabledSiteSearchIds: settings.disabledSiteSearchIds.filter((id) => id !== match.id),
      });
      return { deleted: true, id: match.id, prefix: match.prefix };
    }

    case 'siteSearch.setEnabled': {
      const settings = await storage.getSettings();
      const ref =
        typeof params.id === 'string'
          ? params.id.trim()
          : typeof params.prefix === 'string'
            ? params.prefix.trim()
            : '';
      const enabled = Boolean(params.enabled);
      const lower = ref.toLowerCase();
      const customMatch = settings.customSiteSearches.find(
        (c) => c.id.toLowerCase() === lower || c.prefix.toLowerCase() === lower,
      );
      const builtInMatch = SITE_SEARCHES.find(
        (s) => s.id.toLowerCase() === lower || s.prefix.toLowerCase() === lower,
      );
      const targetId = customMatch?.id ?? builtInMatch?.id;
      if (!targetId) throw new Error(`Site search not found: "${ref}"`);
      const nextDisabled = new Set(settings.disabledSiteSearchIds);
      if (enabled) nextDisabled.delete(targetId);
      else nextDisabled.add(targetId);
      await storage.setSettings({
        ...settings,
        disabledSiteSearchIds: [...nextDisabled],
      });
      return { id: targetId, enabled };
    }

    case 'tabs.list': {
      const rawTabs = await chrome.tabs.query({});
      const tabs = rawTabs
        .filter((t): t is chrome.tabs.Tab & { id: number; url: string } => {
          return (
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

    case 'tabs.focus': {
      const tabId = typeof params.tabId === 'number' ? params.tabId : Number(params.tabId);
      if (!Number.isInteger(tabId) || tabId < 0) throw new Error('A valid tabId is required.');
      const tab = await chrome.tabs.get(tabId);
      await chrome.tabs.update(tabId, { active: true });
      if (typeof tab.windowId === 'number') {
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
      }
      return { focused: true, tabId, windowId: tab.windowId, url: tab.url ?? null };
    }

    case 'space.switch': {
      const spaceRef = typeof params.space === 'string' ? params.space.trim() : '';
      if (!spaceRef) throw new Error('space is required.');
      const space = await resolveSpaceByIdOrName(spaceRef);
      const windowId = await resolveNormalWindowId();
      await engine.run({ type: 'switchSpace', windowId, spaceId: space.id });
      await chrome.windows.update(windowId, { focused: true }).catch(() => undefined);
      return { switched: true, id: space.id, name: space.title, windowId };
    }

    case 'tabs.pinActive': {
      const windowId = await resolveNormalWindowId();
      const [activeTab] = await chrome.tabs.query({ windowId, active: true });
      const url = activeTab?.url?.trim() ?? '';
      if (!activeTab || !/^https?:\/\//i.test(url) || !isSafeNavigableUrl(url)) {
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

    default:
      throw new Error(`Unknown bridge method: ${method}`);
  }
}

export function startNativeBridge(engine: Engine): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.connectNative) return;
  let port: chrome.runtime.Port | null = null;
  let retryDelayMs = 3000;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const connect = () => {
    if (port) return;
    try {
      const nextPort = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      port = nextPort;
      nextPort.onMessage.addListener((raw: unknown) => {
        retryDelayMs = 3000;
        const req = raw as BridgeRequest | undefined;
        if (!req || typeof req.id !== 'string' || typeof req.method !== 'string') return;
        void handleBridgeMethod(engine, req.method, req.params ?? {})
          .then((data) => {
            const resp: BridgeResponse = { id: req.id, ok: true, data };
            try {
              nextPort.postMessage(resp);
            } catch {
              // Port closed mid-request
            }
          })
          .catch((err) => {
            const resp: BridgeResponse = {
              id: req.id,
              ok: false,
              error: {
                code: 'BRIDGE_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
            };
            try {
              nextPort.postMessage(resp);
            } catch {
              // Port closed mid-request
            }
          });
      });

      nextPort.onDisconnect.addListener(() => {
        // Consume lastError silently so Chrome never logs an uncaught error when the optional bridge isn't installed
        const errMsg = chrome.runtime.lastError?.message ?? '';
        port = null;
        if (/not found/i.test(errMsg)) {
          // Optional native host not installed on this machine — don't spam reconnects
          return;
        }
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          connect();
        }, retryDelayMs);
        retryDelayMs = Math.min(30_000, retryDelayMs * 2);
      });
    } catch {
      port = null;
    }
  };

  connect();
}
