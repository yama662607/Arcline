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

export function submenuBox(args: {
  itemTop: number;
  itemBottom: number;
  itemLeft: number;
  itemRight: number;
  submenuWidth: number;
  submenuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}): { top: number; left: number } {
  const margin = args.margin ?? 8;
  const gap = 4;
  const flipLeft = args.itemRight + gap + args.submenuWidth > args.viewportWidth - margin;
  const left = flipLeft
    ? Math.max(margin, args.itemLeft - gap - args.submenuWidth)
    : Math.min(args.itemRight + gap, args.viewportWidth - margin - args.submenuWidth);
  const below = args.viewportHeight - args.itemTop;
  const openUp = below < args.submenuHeight + margin && args.itemBottom > args.submenuHeight;
  const top = openUp
    ? Math.max(margin, args.itemBottom - args.submenuHeight)
    : Math.min(args.itemTop, args.viewportHeight - margin - args.submenuHeight);
  return { top: Math.max(margin, top), left };
}
