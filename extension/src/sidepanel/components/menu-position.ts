/** Pixels to move a menu so its box stays inside the viewport. Negative moves it up. */
export function menuShiftIntoView(
  rect: { top: number; bottom: number },
  viewportHeight: number,
  margin = 8,
): number {
  let shift = 0;
  if (rect.bottom > viewportHeight - margin) {
    shift -= rect.bottom - (viewportHeight - margin);
  }
  if (rect.top + shift < margin) {
    shift += margin - (rect.top + shift);
  }
  return shift;
}

const SUBMENU_ROW_HEIGHT = 32;
const SUBMENU_PADDING = 16;

/**
 * Whether an anchored submenu should open upward (pinned to the item's bottom)
 * so it is not clipped by the bottom edge of the viewport.
 */
export function shouldSubmenuOpenUp(
  itemBottom: number,
  itemCount: number,
  viewportHeight: number,
  margin = 8,
): boolean {
  const estimatedHeight = itemCount * SUBMENU_ROW_HEIGHT + SUBMENU_PADDING;
  return viewportHeight - itemBottom < estimatedHeight + margin;
}
