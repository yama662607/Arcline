import { resolveSpaceMeta, spaceMetaIdKey } from './colors';
import { uniqueName } from './snapshot';
import type { BookmarkNode, CommandOf, SpaceMeta } from './types';

// Renamed Spaces keep their ID metadata. A title shared by another Space still belongs to it.
export function spaceUpdate(
  cmd: CommandOf<'updateSpace'>,
  space: BookmarkNode,
  spaces: BookmarkNode[],
  spaceMeta: Record<string, SpaceMeta>,
  fallbackHue: number,
) {
  const nextTitle = cmd.name?.trim()
    ? cmd.name.trim() === space.title
      ? space.title
      : uniqueName(
          cmd.name.trim(),
          spaces.filter((s) => s.id !== cmd.spaceId).map((s) => s.title),
        )
    : space.title;
  const prevMeta = resolveSpaceMeta(spaceMeta, space.title, space.id) ?? {
    hue: fallbackHue,
  };
  const nextIcon = cmd.icon === '' ? undefined : cmd.icon !== undefined ? cmd.icon : prevMeta.icon;
  const nextMeta = {
    hue: cmd.hue ?? prevMeta.hue,
    icon: nextIcon,
    theme: cmd.theme !== undefined ? cmd.theme : prevMeta.theme,
  };
  const updatedMeta = { ...spaceMeta };
  const otherSharesOldTitle = spaces.some((s) => s.id !== cmd.spaceId && s.title === space.title);
  if (nextTitle !== space.title && !otherSharesOldTitle) {
    delete updatedMeta[space.title];
  }
  updatedMeta[spaceMetaIdKey(cmd.spaceId)] = nextMeta;
  if (!otherSharesOldTitle || nextTitle !== space.title) {
    updatedMeta[nextTitle] = nextMeta;
  }

  return { nextTitle, nextMeta, updatedMeta };
}
