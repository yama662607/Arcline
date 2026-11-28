import { describe, expect, it } from 'vitest';
import {
  mergeMru,
  orderTabsByMru,
  recordMruTab,
  removeMruTab,
  seedMruFromTabs,
  stepSwitcherIndex,
} from '../tab-switcher';

describe('tab-switcher MRU ordering & selection', () => {
  it('moves activated tab to front without duplicates and removes closed tabs', () => {
    let mru: number[] = [];
    mru = recordMruTab(mru, 1);
    mru = recordMruTab(mru, 2);
    mru = recordMruTab(mru, 3);
    mru = recordMruTab(mru, 1);
    expect(mru).toEqual([1, 3, 2]);
    expect(removeMruTab(mru, 3)).toEqual([1, 2]);
  });

  it('orders open tabs by MRU and appends unseen tabs up to limit', () => {
    const tabs = [
      { id: 10, title: 'A' },
      { id: 20, title: 'B' },
      { id: 30, title: 'C' },
      { id: 40, title: 'D' },
    ];
    const ordered = orderTabsByMru(tabs, [30, 10, 999], 3);
    expect(ordered.map((t) => t.id)).toEqual([30, 10, 20]);
  });

  it('wraps selection index forward and backward cleanly', () => {
    expect(stepSwitcherIndex(0, 1, 5)).toBe(1);
    expect(stepSwitcherIndex(4, 1, 5)).toBe(0);
    expect(stepSwitcherIndex(0, -1, 5)).toBe(4);
    expect(stepSwitcherIndex(0, 1, 0)).toBe(0);
  });

  it('rebuilds per-window MRU from lastAccessed after a Service Worker cold start', () => {
    const seeded = seedMruFromTabs([
      { id: 1, windowId: 7, active: false, lastAccessed: 100 },
      { id: 2, windowId: 7, active: true, lastAccessed: 50 },
      { id: 3, windowId: 7, active: false, lastAccessed: 300 },
      { id: 4, windowId: 8, active: true, lastAccessed: 10 },
      { id: 5, windowId: 7, active: false },
      { windowId: 7, active: false, lastAccessed: 999 },
    ]);
    expect(seeded.get(7)).toEqual([2, 3, 1, 5]);
    expect(seeded.get(8)).toEqual([4]);
  });

  it('keeps live activations ahead of the seeded order without duplicates', () => {
    expect(mergeMru([9, 3], [2, 3, 1])).toEqual([9, 3, 2, 1]);
    expect(mergeMru([], [2, 3, 1], 2)).toEqual([2, 3]);
  });
});
