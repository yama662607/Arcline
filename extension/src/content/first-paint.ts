/**
 * Keeps a new page unpainted for a moment, so it first appears together with the docked sidebar
 * instead of jumping aside for it. Chromium goes on showing the previous page until something of
 * the new one is painted, a background included; boxes at `opacity: 0` below the root are not.
 *
 * Not `visibility` or `display`: the page's scripts must be able to focus its elements and read
 * its text and sizes meanwhile.
 */
export interface FirstPaintHold {
  readonly held: boolean;
  release(): void;
}

/** Whatever happens to the code that should release it, no page stays unseen for longer. */
const LONGEST_HOLD_MS = 1000;

export function holdFirstPaint(onRelease?: () => void): FirstPaintHold {
  const painted = performance.getEntriesByName('first-paint').length > 0;
  if (painted || document.hidden) return { held: false, release() {} };
  const still = ':root, :root > * { transition: none !important }';
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`${still}
    :root, body { background: none !important }
    :root > * { opacity: 0 !important }`);
  document.adoptedStyleSheets.push(sheet);
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    clearTimeout(timer);
    // Settle before the page's own transitions apply again, or some pages would fade in.
    sheet.replaceSync(still);
    for (const el of [document.documentElement, document.body]) {
      if (el) void getComputedStyle(el).opacity;
    }
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    onRelease?.();
  };
  const timer = setTimeout(release, LONGEST_HOLD_MS);
  return {
    get held() {
      return held;
    },
    release,
  };
}
