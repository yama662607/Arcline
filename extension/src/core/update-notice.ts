/** Set in storage.local after an update that the sidebar has yet to tell the user about. */
export const UPDATE_NOTICE_KEY = 'arcline:updateNotice';

/** The first version that pictures pages for the Tab Switcher. */
const PICTURES_SINCE = [1, 0, 5] as const;

/** True for an update from a version that took no pictures: those people are told once. */
export function needsUpdateNotice(reason: string, previousVersion: string | undefined): boolean {
  if (reason !== 'update' || !previousVersion) return false;
  const parts = previousVersion.split('.').map(Number);
  for (const [i, since] of PICTURES_SINCE.entries()) {
    const part = parts[i] ?? 0;
    if (part !== since) return part < since;
  }
  return false;
}

/**
 * The Space-switching keys that are left without a binding, as the notice names them; '' when both
 * have one. An update drops the old defaults, but keeps a key the user chose.
 */
export function lostSpaceKeys(previous: string, next: string, isMac: boolean): string {
  const arrows = [!previous && '←', !next && '→'].filter(Boolean).join('/');
  return arrows && `${isMac ? '⌃⇧' : 'Alt+Shift+'}${arrows}`;
}
