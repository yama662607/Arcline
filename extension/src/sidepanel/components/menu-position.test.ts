import { describe, expect, it } from 'vitest';
import { menuShiftIntoView, shouldSubmenuOpenUp } from './menu-position';

describe('menuShiftIntoView', () => {
  it('pulls a menu up when its bottom is past the viewport', () => {
    expect(menuShiftIntoView({ top: 500, bottom: 900 }, 800)).toBe(-108);
  });

  it('leaves a menu that already fits', () => {
    expect(menuShiftIntoView({ top: 40, bottom: 300 }, 800)).toBe(0);
  });

  it('does not push the top above the margin', () => {
    expect(menuShiftIntoView({ top: 20, bottom: 900 }, 400)).toBe(-12);
  });
});

describe('shouldSubmenuOpenUp', () => {
  it('opens downward when there is enough space below the item', () => {
    expect(shouldSubmenuOpenUp(200, 3, 600)).toBe(false);
  });

  it('opens upward when the item is near the bottom of the viewport', () => {
    expect(shouldSubmenuOpenUp(540, 4, 600)).toBe(true);
  });
});
