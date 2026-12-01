export interface SlotRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Places `from` into `slot`, shifting the other items around the held one. */
export function reorderToSlot<T>(items: readonly T[], from: number, slot: number): T[] {
  if (from === slot || from < 0 || slot < 0 || from >= items.length || slot >= items.length) {
    return items.slice();
  }
  const next = items.slice();
  const [item] = next.splice(from, 1);
  if (item === undefined) return items.slice();
  next.splice(slot, 0, item);
  return next;
}

/** Index for `moveFavorite`: the slot the held icon should occupy after the drop. */
export function moveFavoriteCommandIndex(_from: number, slot: number): number {
  return slot;
}

/**
 * Slot under the pointer using the grid's layout, ignoring tiles that are
 * mid-slide. Animated tiles report shifted boxes and would steal the hit.
 */
export function slotIndexInGrid(
  grid: { left: number; top: number },
  cell: { width: number; height: number },
  gapX: number,
  gapY: number,
  columns: number,
  count: number,
  x: number,
  y: number,
): number {
  if (count <= 0 || columns <= 0) return 0;
  const colStride = Math.max(1, cell.width + gapX);
  const rowStride = Math.max(1, cell.height + gapY);
  const col = Math.min(columns - 1, Math.max(0, Math.floor((x - grid.left) / colStride)));
  const rows = Math.ceil(count / columns);
  const row = Math.min(rows - 1, Math.max(0, Math.floor((y - grid.top) / rowStride)));
  return Math.min(count - 1, row * columns + col);
}

/** Cell under the pointer, or the nearest cell when the pointer is in a gap. */
export function slotIndexAtPoint(rects: readonly SlotRect[], x: number, y: number): number {
  if (rects.length === 0) return 0;
  let containing = -1;
  let nearest = 0;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    if (!rect) continue;
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      containing = i;
    }
    const dx = x - (rect.left + rect.right) / 2;
    const dy = y - (rect.top + rect.bottom) / 2;
    const dist = dx * dx + dy * dy;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = i;
    }
  }
  return containing >= 0 ? containing : nearest;
}

/**
 * Short tick when a favorite crosses into a new slot.
 * Desktop Brave has no trackpad actuator, so this is a no-op there.
 * Phones and other browsers that implement Vibration API get a 12ms pulse.
 */
export function pulseReorderHaptic(): void {
  try {
    navigator.vibrate?.(12);
  } catch {
    // The page is not allowed to vibrate.
  }
}
