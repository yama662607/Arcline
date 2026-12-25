/**
 * The arithmetic of fitting a page beside the docked sidebar: a box positioned against the window
 * is recomputed as if the window began at `inset` and were that much narrower.
 */

/** The computed values (as `computedStyleMap` serializes them) that place a box horizontally. */
export interface WindowBox {
  left: string;
  right: string;
  width: string;
  minWidth: string;
  maxWidth: string;
}

export type FitProp = 'left' | 'right' | 'width' | 'min-width' | 'max-width' | 'padding-left';
export type FitPlan = Partial<Record<FitProp, string>>;

const PERCENT_RE = /(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)%/gi;

const px = (value: number): string => `${Math.round(value * 1000) / 1000}px`;

/** Percentages of the window become percentages of the free area. Other lengths stay. */
export function rebasePercent(value: string, inset: number): string {
  if (!value.includes('%')) return value;
  const rebased = value.replace(
    PERCENT_RE,
    (_, percent: string) => `(${percent}% - ${px((Number(percent) * inset) / 100)})`,
  );
  return `calc(${rebased})`;
}

/** `100vw` computes to the window's width in px; so does a width a script read from the window. */
function rebaseWidth(value: string, inset: number, windowWidth: number): string {
  const fixed = /^([\d.]+)px$/.exec(value);
  if (fixed && Math.abs(Number(fixed[1]) - windowWidth) <= 1) return px(windowWidth - inset);
  return rebasePercent(value, inset);
}

/** Only the properties that must change; empty when the box already follows the page. */
export function planWindowBox(box: WindowBox, inset: number, windowWidth: number): FitPlan {
  const plan: FitPlan = {};
  if (box.left !== 'auto') plan.left = `calc(${rebasePercent(box.left, inset)} + ${px(inset)})`;
  const rest: [FitProp, string, string][] = [
    ['right', box.right, rebasePercent(box.right, inset)],
    ['width', box.width, rebaseWidth(box.width, inset, windowWidth)],
    ['min-width', box.minWidth, rebaseWidth(box.minWidth, inset, windowWidth)],
    ['max-width', box.maxWidth, rebasePercent(box.maxWidth, inset)],
  ];
  for (const [prop, before, after] of rest) {
    if (after !== before) plan[prop] = after;
  }
  return plan;
}

/**
 * For a box that must go on starting at the window's edge, because scripts place its children by
 * window coordinates: its content is moved with padding instead. `contentWidth`: the width it is
 * given leaves the padding out.
 */
export function planLayer(
  box: WindowBox & { paddingLeft: string },
  contentWidth: boolean,
  inset: number,
  windowWidth: number,
): FitPlan {
  const plan: FitPlan = { 'padding-left': `calc(${box.paddingLeft} + ${px(inset)})` };
  if (!contentWidth) return plan;
  const { width, 'min-width': minWidth } = planWindowBox(box, inset, windowWidth);
  if (width) plan.width = width;
  if (minWidth) plan['min-width'] = minWidth;
  return plan;
}

/** Gap kept from the sidebar when a script put a box partly under it. */
const NUDGE_GAP_PX = 8;
/** Closer to the window's edge than this, a box is attached to the edge rather than to an anchor. */
const EDGE_ATTACHED_PX = 24;

/**
 * How far to move a box whose place a script worked out from what is on screen (a menu under its
 * button). It is already right where the page was moved to; only one reaching under the sidebar moves.
 */
export function shiftForScriptPlaced(
  rect: { left: number; right: number },
  inset: number,
  windowWidth: number,
): number {
  if (rect.left >= inset - 1 || rect.right <= 0) return 0;
  if (rect.left <= EDGE_ATTACHED_PX) return inset;
  const clear = inset - rect.left;
  return Math.max(clear, Math.min(clear + NUDGE_GAP_PX, windowWidth - rect.right));
}

const LENGTH = String.raw`(?:[^()<>=]|\([^()]*\))+?`;
const MEDIA_WIDTH_RES = [
  // (min-width: 60em), (width: 800px)
  new RegExp(String.raw`(\(\s*(?:min-|max-)?width\s*:\s*)(${LENGTH})(\s*\))`, 'gi'),
  // (width >= 60em)
  new RegExp(String.raw`(\(\s*width\s*[<>]?=?\s*)(${LENGTH})(\s*\))`, 'gi'),
  // (400px <= width ...
  new RegExp(String.raw`(\(\s*)(${LENGTH})(\s*[<>]=?\s*width\b)`, 'gi'),
  // ... <= width < 60em)
  new RegExp(String.raw`([<>]=?\s*width\s*[<>]=?\s*)(${LENGTH})(\s*\))`, 'gi'),
];

/** A media query that asks about the window's width, asking about the free area instead. */
export function rebaseMedia(media: string, inset: number): string {
  if (!media.includes('width')) return media;
  return MEDIA_WIDTH_RES.reduce(
    (text, re) =>
      text.replace(re, (whole, before: string, length: string, after: string) =>
        // An earlier pattern has already moved this bound.
        length.startsWith('calc(') && length.endsWith(`+ ${px(inset)})`)
          ? whole
          : `${before}calc(${length} + ${px(inset)})${after}`,
      ),
    media,
  );
}

/** A `vw` length, or something in which one is only text: an address, a string. */
const VIEWPORT_WIDTH_UNIT =
  /url\([^)]*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<![\w.#-])(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([sld]?v(?:w|i)\b)/gi;

/** A CSS value whose `vw` lengths are shares of the free area instead of the window. */
export function rebaseViewportUnits(css: string, inset: number): string {
  if (!/v[wi]\b/i.test(css)) return css;
  return css.replace(VIEWPORT_WIDTH_UNIT, (whole, share: string | undefined, unit: string) =>
    !Number(share) ? whole : `calc(${share}${unit} - ${px((Number(share) * inset) / 100)})`,
  );
}
