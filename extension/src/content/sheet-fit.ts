import { rebaseMedia, rebaseViewportUnits } from '../core/page-fit';

/**
 * Stylesheets know only the whole window: `vw` units and width media queries. Beside the docked
 * sidebar both are rewritten in place to mean the page's room. A media query is touched only when
 * the sidebar changes its answer. Stylesheets of other origins without CORS cannot be read.
 */
export interface SheetFit {
  /** The fast mutation path checks additions. A full scan also checks CSSOM-only changes. */
  update(
    roots: Iterable<Document | ShadowRoot>,
    inset: number,
    windowWidth: number,
    full?: boolean,
  ): void;
  queriesChanged(): boolean;
  /** Gives the page its own media queries back, until `reset`. */
  releaseQueries(): void;
  reset(): void;
}

interface Rewrite {
  original: string;
  /** What this module wrote, or null while the page's own text stands. */
  written: string | null;
}

type StyledRule = CSSRule & { readonly style: CSSStyleDeclaration };
/** Shorthands whose name is not the beginning of their longhands' names. */
const SHORTHANDS: Partial<Record<string, string>> = {
  left: 'inset',
  right: 'inset',
  'column-gap': 'gap',
};
type BlockRewrite = Map<string, { original: string; written: string; priority: string }>;

interface Decl {
  prop: string;
  value: string;
  /** True when read from a shorthand after a longhand returned empty (pending substitution). */
  shorthand: boolean;
}

/**
 * The declarations of a rule, one by one. Pending-substitution longhands (empty values from a
 * shorthand with `var()`) walk up to their shorthand when CSSOM still exposes it; shorthands are
 * ordered before longhands so applying or restoring a shorthand never clobbers an override.
 */
function declarations(style: CSSStyleDeclaration): Decl[] {
  const seen = new Set<string>();
  const out: Decl[] = [];
  for (const longhand of [...style]) {
    // Empty for a longhand set by a shorthand with `var()`: then the shorthand has the value.
    let prop = longhand;
    while (!style.getPropertyValue(prop) && prop.includes('-', 1)) {
      prop = prop.slice(0, prop.lastIndexOf('-'));
    }
    if (!style.getPropertyValue(prop)) prop = SHORTHANDS[longhand] ?? prop;
    const value = style.getPropertyValue(prop);
    if (!value || seen.has(prop)) continue;
    seen.add(prop);
    out.push({ prop, value, shorthand: prop !== longhand });
  }
  // Shorthands before longhands so applying or restoring a shorthand never clobbers an override.
  out.sort((a, b) => {
    if (a.shorthand !== b.shorthand) return a.shorthand ? -1 : 1;
    return a.prop.split('-').length - b.prop.split('-').length;
  });
  return out;
}

function isLonghandOf(prop: string, shorthand: string): boolean {
  return prop !== shorthand && (prop.startsWith(`${shorthand}-`) || SHORTHANDS[prop] === shorthand);
}

export function createSheetFit(): SheetFit {
  // Held strongly: a rule met again must be recognised, or it would be rewritten twice.
  const queries = new Map<MediaList, Rewrite>();
  const blocks = new Map<StyledRule, BlockRewrite>();
  let read = new WeakMap<CSSStyleSheet, { count: number; last: CSSRule | undefined }>();
  let answers = new Map<string, string | null>();
  let measuredFor = '';
  let inset = 0;
  let queriesReleased = false;

  /** The rewritten query when its answer differs from the original's. */
  function rewrittenQuery(original: string): string | null {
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

  function applyQuery(media: MediaList, entry: Rewrite): void {
    const next = rewrittenQuery(entry.original);
    if (next === null && entry.written === null) return;
    media.mediaText = next ?? entry.original;
    entry.written = next === null ? null : media.mediaText;
  }

  function applyBlock({ style }: StyledRule, block: BlockRewrite): void {
    for (const [prop, entry] of block) {
      style.setProperty(prop, rebaseViewportUnits(entry.original, inset), entry.priority);
      entry.written = style.getPropertyValue(prop);
    }
  }

  function addQuery(media: MediaList | undefined): void {
    if (
      queriesReleased ||
      !media?.length ||
      queries.has(media) ||
      !media.mediaText.includes('width')
    )
      return;
    const entry = { original: media.mediaText, written: null };
    queries.set(media, entry);
    applyQuery(media, entry);
  }

  function addBlock(rule: StyledRule): void {
    if (!rule.style.length || blocks.has(rule)) return;
    const { cssText } = rule.style;
    if (rebaseViewportUnits(cssText, inset) === cssText) return;
    const decls = declarations(rule.style);
    const rewrittenShorthands = new Set<string>();
    const hits = new Set<string>();
    for (const { prop, value, shorthand } of decls) {
      if (rebaseViewportUnits(value, inset) === value) continue;
      hits.add(prop);
      if (shorthand) rewrittenShorthands.add(prop);
    }
    if (hits.size === 0) return;
    const block: BlockRewrite = new Map();
    for (const { prop, value } of decls) {
      const shadowed = [...rewrittenShorthands].some((s) => isLonghandOf(prop, s));
      if (!hits.has(prop) && !shadowed) continue;
      block.set(prop, {
        original: value,
        written: '',
        priority: rule.style.getPropertyPriority(prop),
      });
    }
    blocks.set(rule, block);
    applyBlock(rule, block);
  }

  function readRules(rules: CSSRuleList, from: number): void {
    for (let i = from; i < rules.length; i++) {
      const rule = rules[i];
      if (!rule) continue;
      if ('style' in rule) addBlock(rule as StyledRule);
      if (rule instanceof CSSMediaRule) addQuery(rule.media);
      if (rule instanceof CSSImportRule) {
        addQuery(rule.media);
        if (rule.styleSheet) readSheet(rule.styleSheet);
      }
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested?.length) readRules(nested, 0);
    }
  }

  function readSheet(sheet: CSSStyleSheet): void {
    addQuery(sheet.media);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    const before = read.get(sheet);
    if (before?.count === rules.length) return;
    // CSS-in-JS also inserts rules in the middle: then the last one seen has moved.
    const appended = before && before.count > 0 && rules[before.count - 1] === before.last;
    read.set(sheet, { count: rules.length, last: rules[rules.length - 1] });
    readRules(rules, appended ? before.count : 0);
  }

  function restoreQueries(): void {
    for (const [media, { original, written }] of queries) {
      if (written !== null && media.mediaText === written) media.mediaText = original;
    }
    queries.clear();
  }

  function restoreBlock({ style }: StyledRule, block: BlockRewrite): void {
    for (const [prop, { original, written }] of block) {
      if (style.getPropertyValue(prop) === written) {
        style.setProperty(prop, original, style.getPropertyPriority(prop));
      }
    }
  }

  function rescan(): void {
    // CSSOM has no mutation observer. Rule count and last-rule identity can't see an
    // in-place replacement or insertRule() inside an existing @media / @supports.
    read = new WeakMap();
    for (const [media, { original, written }] of queries) {
      if (media.mediaText !== (written ?? original)) queries.delete(media);
    }
    for (const [rule, block] of blocks) {
      const { style } = rule;
      for (const [prop, { written, priority }] of block) {
        if (
          style.getPropertyValue(prop) === written &&
          style.getPropertyPriority(prop) === priority
        )
          continue;
        // Re-read this rule from its latest declarations, without rebasing unchanged lengths twice.
        restoreBlock(rule, block);
        blocks.delete(rule);
        break;
      }
    }
  }

  return {
    update(roots, nextInset, windowWidth, full = false) {
      const widths = `${nextInset}/${windowWidth}`;
      if (full || widths !== measuredFor) rescan();
      if (widths !== measuredFor) {
        const moved = nextInset !== inset;
        measuredFor = widths;
        inset = nextInset;
        answers = new Map();
        for (const [media, entry] of queries) applyQuery(media, entry);
        if (moved) for (const [rule, block] of blocks) applyBlock(rule, block);
      }
      for (const root of roots) {
        for (const sheet of root.styleSheets) readSheet(sheet);
        for (const sheet of root.adoptedStyleSheets) readSheet(sheet);
      }
    },
    queriesChanged: () => [...queries.values()].some(({ written }) => written !== null),
    releaseQueries() {
      queriesReleased = true;
      restoreQueries();
    },
    reset() {
      restoreQueries();
      for (const [rule, block] of blocks) restoreBlock(rule, block);
      blocks.clear();
      queriesReleased = false;
      read = new WeakMap();
      measuredFor = '';
      inset = 0;
    },
  };
}
