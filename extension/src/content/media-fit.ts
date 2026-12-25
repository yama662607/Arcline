import { rebaseMedia } from '../core/page-fit';

/**
 * Media queries keep asking about the whole window, so beside the docked sidebar a page can pick a
 * layout wider than its room. The width conditions whose answer the sidebar changes are rewritten
 * in place; the others stay untouched. Stylesheets of other origins without CORS cannot be read.
 */
export interface MediaFit {
  /** Looks at rules added since the last call; at all of them again when the widths changed. */
  update(roots: Iterable<Document | ShadowRoot>, inset: number, windowWidth: number): void;
  reset(): void;
}

interface Known {
  original: string;
  /** What this module wrote, or null while the page's own query stands. */
  written: string | null;
}

export function createMediaFit(): MediaFit {
  const known = new Map<MediaList, Known>();
  let ruleCounts = new WeakMap<CSSStyleSheet, number>();
  let answers = new Map<string, string | null>();
  let measuredFor = '';

  /** The rewritten query when its answer differs from the original's. */
  function rewritten(original: string, inset: number): string | null {
    let answer = answers.get(original);
    if (answer === undefined) {
      const rebased = rebaseMedia(original, inset);
      const differs =
        rebased !== original && matchMedia(rebased).matches !== matchMedia(original).matches;
      answer = differs ? rebased : null;
      answers.set(original, answer);
    }
    return answer;
  }

  function apply(media: MediaList, entry: Known, inset: number): void {
    const next = rewritten(entry.original, inset);
    if (next === entry.written) return;
    media.mediaText = next ?? entry.original;
    entry.written = next === null ? null : media.mediaText;
  }

  function add(media: MediaList | undefined, inset: number): void {
    if (!media?.length || known.has(media) || !media.mediaText.includes('width')) return;
    const entry = { original: media.mediaText, written: null };
    known.set(media, entry);
    apply(media, entry, inset);
  }

  function readRules(rules: CSSRuleList, from: number, inset: number): void {
    for (let i = from; i < rules.length; i++) {
      const rule = rules[i];
      if (rule instanceof CSSMediaRule) add(rule.media, inset);
      if (rule instanceof CSSImportRule) {
        add(rule.media, inset);
        if (rule.styleSheet) readSheet(rule.styleSheet, inset);
      }
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested?.length) readRules(nested, 0, inset);
    }
  }

  function readSheet(sheet: CSSStyleSheet, inset: number): void {
    add(sheet.media, inset);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    const seen = ruleCounts.get(sheet) ?? 0;
    if (rules.length === seen) return;
    ruleCounts.set(sheet, rules.length);
    readRules(rules, rules.length > seen ? seen : 0, inset);
  }

  return {
    update(roots, inset, windowWidth) {
      const widths = `${inset}/${windowWidth}`;
      if (widths !== measuredFor) {
        measuredFor = widths;
        answers = new Map();
        for (const [media, entry] of known) apply(media, entry, inset);
      }
      for (const root of roots) {
        for (const sheet of root.styleSheets) readSheet(sheet, inset);
        for (const sheet of root.adoptedStyleSheets) readSheet(sheet, inset);
      }
    },
    reset() {
      for (const [media, entry] of known) {
        if (entry.written !== null) media.mediaText = entry.original;
      }
      known.clear();
      ruleCounts = new WeakMap();
      measuredFor = '';
    },
  };
}
