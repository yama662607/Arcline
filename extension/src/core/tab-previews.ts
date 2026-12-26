/**
 * Page previews for the Tab Switcher. The Service Worker captures the visible tab when it has
 * settled, shrinks it to a small WebP, and keeps it in `chrome.storage.session`: memory only,
 * cleared when the browser quits, out of reach of content scripts. These are the pure parts.
 */

export const PREVIEW_KEY_PREFIX = 'arcline:preview:';
/** tabId → when it was captured and how many bytes its entry takes, for eviction. */
export const PREVIEW_INDEX_KEY = 'arcline:previewIndex';

/** Stored width and height (16:10): twice the largest card, for sharp Retina previews. */
export const PREVIEW_WIDTH = 480;
export const PREVIEW_HEIGHT = 300;
/** Kept well under storage.session's 10 MB, which other Arcline state shares. */
export const PREVIEW_LIMITS = { maxCount: 150, maxBytes: 6_000_000 } as const;

export interface PreviewEntry {
  /** The page the picture shows; a tab that has since moved on shows no preview. */
  url: string;
  at: number;
  /** A data: URL (image/webp). */
  data: string;
}

export type PreviewIndex = Record<string, { at: number; bytes: number }>;

export function previewKey(tabId: number): string {
  return `${PREVIEW_KEY_PREFIX}${tabId}`;
}

/** The tab ids to drop, oldest first, until the index is within both limits. */
export function previewsToEvict(
  index: PreviewIndex,
  limits: { maxCount: number; maxBytes: number } = PREVIEW_LIMITS,
): number[] {
  const entries = Object.entries(index).sort((a, b) => a[1].at - b[1].at);
  let count = entries.length;
  let bytes = entries.reduce((sum, [, e]) => sum + e.bytes, 0);
  const drop: number[] = [];
  for (const [id, e] of entries) {
    if (count <= limits.maxCount && bytes <= limits.maxBytes) break;
    drop.push(Number(id));
    count -= 1;
    bytes -= e.bytes;
  }
  return drop;
}

/** The same page, ignoring the fragment (in-page anchors do not change what it looks like). */
export function previewMatches(previewUrl: string, tabUrl: string): boolean {
  const strip = (u: string) => u.split('#')[0];
  return strip(previewUrl) === strip(tabUrl);
}

/**
 * The part of a `width`×`height` capture to keep: the top of the page in the preview's 16:10
 * shape, full width (a tall page keeps its top, a wide one its middle). `dockedShare` is how much
 * of the width, from the left, the docked sidebar takes; it is left out.
 */
export function previewCrop(
  width: number,
  height: number,
  dockedShare = 0,
): { sx: number; sy: number; sw: number; sh: number } {
  const ratio = PREVIEW_WIDTH / PREVIEW_HEIGHT;
  const sidebar = Math.round(width * dockedShare);
  if (sidebar > 0) {
    const page = previewCrop(width - sidebar, height);
    return { ...page, sx: page.sx + sidebar };
  }
  if (width / height > ratio) {
    const sw = Math.round(height * ratio);
    return { sx: Math.round((width - sw) / 2), sy: 0, sw, sh: height };
  }
  return { sx: 0, sy: 0, sw: width, sh: Math.round(width / ratio) };
}

/** Pages worth capturing: browser pages refuse it (the Web Store too, which fails quietly). */
export function isCapturableUrl(url: string | undefined): boolean {
  return Boolean(url && /^(https?|file):/.test(url));
}
