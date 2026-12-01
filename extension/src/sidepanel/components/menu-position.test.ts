import { describe, expect, it } from 'vitest';
import { menuShiftIntoView, submenuBox } from './menu-position';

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

describe('submenuBox', () => {
  it('opens to the right of the item', () => {
    expect(
      submenuBox({
        itemTop: 100,
        itemBottom: 132,
        itemLeft: 20,
        itemRight: 220,
        submenuWidth: 180,
        submenuHeight: 80,
        viewportWidth: 800,
        viewportHeight: 600,
      }),
    ).toEqual({ top: 100, left: 224 });
  });

  it('opens upward when the item is near the bottom', () => {
    const box = submenuBox({
      itemTop: 540,
      itemBottom: 572,
      itemLeft: 20,
      itemRight: 220,
      submenuWidth: 180,
      submenuHeight: 160,
      viewportWidth: 800,
      viewportHeight: 600,
    });
    expect(box.top).toBeLessThan(540);
    expect(box.top + 160).toBeLessThanOrEqual(600);
  });
});
