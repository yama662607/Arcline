import { describe, expect, it } from 'vitest';
import { moveFavoriteCommandIndex, reorderToSlot, slotIndexInGrid } from './favorite-reorder';

describe('reorderToSlot', () => {
  const items = ['a', 'b', 'c', 'd'];

  it('puts the held item in the slot under the pointer when dragging forward', () => {
    expect(reorderToSlot(items, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('puts the held item in the slot under the pointer when dragging backward', () => {
    expect(reorderToSlot(items, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('leaves the list unchanged when the slot is the item itself', () => {
    expect(reorderToSlot(items, 1, 1)).toEqual(items);
  });
});

describe('moveFavoriteCommandIndex', () => {
  it('passes the slot under the pointer through to the bookmark engine', () => {
    expect(moveFavoriteCommandIndex(0, 2)).toBe(2);
    expect(moveFavoriteCommandIndex(3, 1)).toBe(1);
    expect(moveFavoriteCommandIndex(2, 0)).toBe(0);
  });
});

describe('slotIndexInGrid', () => {
  const grid = { left: 12, top: 10 };
  const cell = { width: 68, height: 48 };

  it('maps the pointer onto a column and row, ignoring sliding tiles', () => {
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 4, 198, 30)).toBe(2);
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 4, 40, 30)).toBe(0);
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 8, 40, 90)).toBe(4);
  });

  it('clamps out-of-bounds coordinates to valid slot indices', () => {
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 5, -50, -50)).toBe(0);
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 5, 999, 999)).toBe(4);
    expect(slotIndexInGrid(grid, cell, 8, 8, 4, 0, 40, 30)).toBe(0);
  });
});
