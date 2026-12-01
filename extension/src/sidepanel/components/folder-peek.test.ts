import { describe, expect, it } from 'vitest';
import type { PinnedNode } from '../../core/types';
import { findPinnedFolder, peekAge } from './folder-peek';

const NOW = Date.UTC(2026, 11, 1);

describe('peekAge', () => {
  it('buckets visits the way a folder preview reads', () => {
    expect(peekAge(NOW, NOW - 20_000)).toEqual({ kind: 'justNow' });
    expect(peekAge(NOW, NOW - 5 * 60_000)).toEqual({ kind: 'minutes', count: 5 });
    expect(peekAge(NOW, NOW - 3 * 3_600_000)).toEqual({ kind: 'hours', count: 3 });
    expect(peekAge(NOW, NOW - 2 * 86_400_000)).toEqual({ kind: 'days', count: 2 });
    expect(peekAge(NOW, NOW - 8 * 86_400_000)).toEqual({ kind: 'weeks', count: 1 });
    expect(peekAge(NOW, NOW - 60 * 86_400_000)).toEqual({ kind: 'months', count: 2 });
    expect(peekAge(NOW, NOW - 400 * 86_400_000)).toEqual({ kind: 'years', count: 1 });
  });

  it('ignores a missing visit time', () => {
    expect(peekAge(NOW, 0)).toBeNull();
  });
});

describe('findPinnedFolder', () => {
  const nodes: PinnedNode[] = [
    {
      kind: 'folder',
      id: 'outer',
      title: 'Outer',
      children: [
        { kind: 'pin', id: 'p', title: 'Pin', url: 'https://example.com' },
        { kind: 'folder', id: 'inner', title: 'Inner', children: [] },
      ],
    },
  ];

  it('finds a nested folder', () => {
    expect(findPinnedFolder(nodes, 'inner')?.title).toBe('Inner');
    expect(findPinnedFolder(nodes, 'missing')).toBeNull();
  });
});
