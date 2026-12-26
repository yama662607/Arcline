import { resolveSpaceMeta, spaceHue } from '../core/colors';
import { spaceFolders } from '../core/snapshot';
import type { BookmarkNode } from '../core/types';
import type { Engine } from './engine';
import { loadRoot } from '../shared/root';
import { storage } from '../shared/storage';
import {
  resolveNormalWindowId,
  resolveSpaceByIdOrName,
  toTreeDto,
  resolveNodePath,
  summarizeTree,
} from './bridge-context';

export async function ping() {
  const { ids, root } = await loadRoot();
  const spaces = spaceFolders(root, ids.favoritesId);
  return {
    extensionId: chrome.runtime.id,
    version: chrome.runtime.getManifest().version,
    spacesCount: spaces.length,
  };
}

export async function listSpaces() {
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

export async function createSpace(engine: Engine, params: Record<string, unknown>) {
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

export async function renameSpace(engine: Engine, params: Record<string, unknown>) {
  const spaceRef = typeof params.space === 'string' ? params.space : '';
  const name = typeof params.name === 'string' ? params.name.trim() : '';
  if (!name) throw new Error('name is required.');
  const space = await resolveSpaceByIdOrName(spaceRef);
  await engine.run({ type: 'updateSpace', spaceId: space.id, name });
  return { id: space.id, previousName: space.title, name };
}

export async function spaceTree(params: Record<string, unknown>) {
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

export async function themeSpace(engine: Engine, params: Record<string, unknown>) {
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

export async function deleteSpace(engine: Engine, params: Record<string, unknown>) {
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

export async function switchSpace(engine: Engine, params: Record<string, unknown>) {
  const spaceRef = typeof params.space === 'string' ? params.space.trim() : '';
  if (!spaceRef) throw new Error('space is required.');
  const space = await resolveSpaceByIdOrName(spaceRef);
  const windowId = await resolveNormalWindowId();
  await engine.run({ type: 'switchSpace', windowId, spaceId: space.id });
  await chrome.windows.update(windowId, { focused: true }).catch(() => undefined);
  return { switched: true, id: space.id, name: space.title, windowId };
}
