import type { PinnedFolder, PinnedNode } from '../../core/types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type PeekAge =
  | { kind: 'justNow' }
  | { kind: 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years'; count: number };

/** Relative age for a folder-peek row. `then` is epoch milliseconds. */
export function peekAge(now: number, then: number): PeekAge | null {
  if (!Number.isFinite(then) || then <= 0 || then > now + MINUTE) return null;
  const delta = now - then;
  if (delta < MINUTE) return { kind: 'justNow' };
  if (delta < HOUR) return { kind: 'minutes', count: Math.max(1, Math.floor(delta / MINUTE)) };
  if (delta < DAY) return { kind: 'hours', count: Math.max(1, Math.floor(delta / HOUR)) };
  if (delta < 7 * DAY) return { kind: 'days', count: Math.max(1, Math.floor(delta / DAY)) };
  if (delta < 30 * DAY) {
    return { kind: 'weeks', count: Math.max(1, Math.floor(delta / (7 * DAY))) };
  }
  if (delta < 365 * DAY) {
    return { kind: 'months', count: Math.max(1, Math.floor(delta / (30 * DAY))) };
  }
  return { kind: 'years', count: Math.max(1, Math.floor(delta / (365 * DAY))) };
}

export function findPinnedFolder(nodes: readonly PinnedNode[], id: string): PinnedFolder | null {
  for (const node of nodes) {
    if (node.kind !== 'folder') continue;
    if (node.id === id) return node;
    const nested = findPinnedFolder(node.children, id);
    if (nested) return nested;
  }
  return null;
}
