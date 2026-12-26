import { debugFallback, debugWarn } from '../shared/debug-log';
import { spaceFolders } from '../core/snapshot';
import type { BookmarkNode } from '../core/types';
import { loadRoot } from '../shared/root';

export async function resolveNormalWindowId(): Promise<number> {
  const win = await chrome.windows
    .getLastFocused({ windowTypes: ['normal'] })
    .catch(debugWarn('bridge: windows.getLastFocused'));
  if (win?.id !== undefined) {
    if (win.incognito !== false) throw new Error('Choose a non-private browser window first.');
    return win.id;
  }
  const all = await chrome.windows
    .getAll({ windowTypes: ['normal'] })
    .catch(debugFallback('bridge: windows.getAll', [] as chrome.windows.Window[]));
  const fallback = all.find(
    (candidate) => candidate.incognito === false && candidate.id !== undefined,
  );
  if (fallback?.id !== undefined) return fallback.id;
  throw new Error('No normal browser window is open.');
}

export async function resolveSpaceByIdOrName(spaceRef: string): Promise<BookmarkNode> {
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

export function toTreeDto(nodes: BookmarkNode[] | undefined): TreeNodeDto[] {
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

export async function resolveNodePath(id: string): Promise<string[]> {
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

export function summarizeTree(node: BookmarkNode): { pins: number; folders: number } {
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
