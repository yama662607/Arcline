import { describe, expect, it } from 'vitest';
import {
  moveFavoriteCommandIndex,
  reorderToSlot,
  slotIndexAtPoint,
  slotIndexInGrid,
} from './favorite-reorder';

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
});

describe('slotIndexAtPoint', () => {
  const rects = [
    { left: 0, top: 0, right: 40, bottom: 40 },
    { left: 48, top: 0, right: 88, bottom: 40 },
  ];

  it('returns the cell that contains the pointer', () => {
    expect(slotIndexAtPoint(rects, 60, 10)).toBe(1);
  });

  it('returns the nearest cell when the pointer is in the gap', () => {
    expect(slotIndexAtPoint(rects, 46, 10)).toBe(1);
    expect(slotIndexAtPoint(rects, 42, 10)).toBe(0);
  });
});
