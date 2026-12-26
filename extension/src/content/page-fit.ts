import { type FitPlan, planLayer, planWindowBox, shiftForScriptPlaced } from '../core/page-fit';
import { createSheetFit } from './sheet-fit';

/**
 * Lays the page out in the part of the window the docked sidebar leaves free.
 *
 * Padding on the root moves everything in normal flow. Padding, not margin: the root box still
 * starts at the window's edge, which is what menu-positioning scripts measure from. Three kinds of
 * box do not follow it and are corrected one by one, with inline styles that `hide` takes back:
 * - boxes positioned against the window (fixed, or absolute with no positioned ancestor);
 * - boxes as wide as the window (`100vw`), which would stick out on the right;
 * - of the first kind, those a script placed from what is on screen: already right, only kept clear.
 * Transparent layers over the whole window, in which libraries place menus by window coordinates,
 * keep their place too and get padding like the root.
 * `sheet-fit` rewrites `vw` units and width media queries in the page's stylesheets first; what is
 * left for this module are the boxes no stylesheet rule can put right.
 */
export interface PageFit {
  /** Fits the page beside a sidebar `inset` CSS px wide. Call again to change the width. */
  show(inset: number): void;
  hide(): void;
}

type StyledElement = Element & ElementCSSInlineStyle;
interface SavedStyle {
  value: string;
  priority: string;
  ours: string;
}

/** Below this many elements a change is handled at once; more waits for the next frame. */
const SMALL_CHANGE = 400;
/** A page's own observer may answer every correction with a change of its own, without end. */
const RUNS_AT_ONCE_PER_FRAME = 20;
const FULL_SCAN_DELAY_MS = 120;
/** A full scan may take at most about 1/20 of the time on a page that keeps changing. */
const FULL_SCAN_COST_FACTOR = 20;
/** Up to this cost, a full scan can follow the sidebar's edge as it is dragged. */
const CHEAP_SCAN_MS = 8;
const DRAG_PAUSE_MS = 150;
/** Late stylesheets, custom elements and scripts leave no mutation to react to. */
const SETTLE_SCANS_MS = [0, 400, 1500, 4000];
const MOVES_SIDEWAYS = /\b(?:all|left|right|width|margin|inset|inline-size)\b/;

const root = document.documentElement;

function flatParent(el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  if (el.parentElement) return el.parentElement;
  const node = el.getRootNode();
  return node instanceof ShadowRoot ? node.host : null;
}

function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  if (!el.localName.includes('-') || !(el instanceof HTMLElement)) return null;
  return chrome.dom?.openOrClosedShadowRoot?.(el) ?? null;
}

/** Whether fixed descendants are positioned against this box instead of the window. */
function holdsFixed(s: CSSStyleDeclaration): boolean {
  return (
    s.transform !== 'none' ||
    s.translate !== 'none' ||
    s.scale !== 'none' ||
    s.rotate !== 'none' ||
    s.perspective !== 'none' ||
    s.filter !== 'none' ||
    s.backdropFilter !== 'none' ||
    s.transformStyle === 'preserve-3d' ||
    s.contentVisibility === 'auto' ||
    /paint|layout|strict|content/.test(s.contain) ||
    /transform|translate|scale|rotate|perspective|filter/.test(s.willChange)
  );
}

/** `layers`: boxes that still start at the window's edge, so being placed in one is the same. */
function isAgainstWindow(el: Element, position: string, layers: ReadonlySet<Element>): boolean {
  if (el.matches(':modal, :popover-open')) return true;
  for (let p = flatParent(el); p && p !== root; p = flatParent(p)) {
    const s = getComputedStyle(p);
    if (holdsFixed(s) || (position === 'absolute' && s.position !== 'static')) return layers.has(p);
  }
  return true;
}

function hasOwnText(el: Element): boolean {
  return [...el.childNodes].some((node) => node instanceof Text && node.data.trim() !== '');
}

function chromeWidth(s: CSSStyleDeclaration): number {
  if (s.boxSizing === 'border-box') return 0;
  return [s.paddingLeft, s.paddingRight, s.borderLeftWidth, s.borderRightWidth]
    .map(Number.parseFloat)
    .reduce((a, b) => a + b, 0);
}

function hasVisibleOverflowToBody(el: Element): boolean {
  let p = flatParent(el);
  while (p && p !== document.body && getComputedStyle(p).overflowX === 'visible') {
    p = flatParent(p);
  }
  return p === document.body;
}

function isFlexItem(el: Element): boolean {
  const parent = flatParent(el);
  return parent !== null && getComputedStyle(parent).display.includes('flex');
}

function isOwnElement(el: Element): boolean {
  return el.hasAttribute('data-arcline-overlay') || el.hasAttribute('data-arcline-tab-switcher');
}

/** A script wrote this box's place on the element itself: menus, tooltips, dragged windows. */
function isScriptPlaced(style: CSSStyleDeclaration, left: string): boolean {
  // A share of the window is a place in the layout, whatever the transform adds to it.
  if (left.includes('%')) return false;
  if (/^-?[\d.]+px$/.test(style.left) || /translate|matrix/.test(style.transform)) return true;
  if (style.translate) return true;
  if (!left.endsWith('px')) return false;
  // `left: var(--x)` with `--x` written on the element.
  for (const name of style) {
    if (name.startsWith('--') && style.getPropertyValue(name).trim() === left) return true;
  }
  return false;
}

export function createPageFit(): PageFit {
  let inset = 0;
  const sheet = new CSSStyleSheet();
  const saved = new Map<StyledElement, Map<string, SavedStyle>>();
  /** Every box found to be positioned against the window, corrected or not. */
  const againstWindow = new Set<StyledElement>();
  const layers = new Set<Element>();
  const thinLayers = new WeakSet<Element>();
  const roots = new Set<Document | ShadowRoot>();
  /** Shadow roots whose stylesheets are to be read at the next run; the document's always are. */
  const unreadRoots = new Set<ShadowRoot>();
  const sheets = createSheetFit();
  const added = new Set<Element>();
  const touched = new Set<Element>();
  const deferred = new WeakSet<Animation>();
  let frame = 0;
  let scanFrame = 0;
  let runsThisFrame = 0;
  let fullTimer: ReturnType<typeof setTimeout> | undefined;
  let fittedInset = 0;
  let lastScanCost = 0;
  let lastScanEnd = 0;
  let settleTimers: ReturnType<typeof setTimeout>[] = [];
  let pageTold = true;
  /** The user has pressed something: a box over the content may be a menu they opened. */
  let interacted = false;

  const windowWidth = () => root.clientWidth;

  function write(el: StyledElement, prop: string, value: string): void {
    let props = saved.get(el);
    if (!props) {
      props = new Map();
      saved.set(el, props);
    }
    const before = props.get(prop) ?? {
      value: el.style.getPropertyValue(prop),
      priority: el.style.getPropertyPriority(prop),
      ours: '',
    };
    el.style.setProperty(prop, value, 'important');
    props.set(prop, { ...before, ours: el.style.getPropertyValue(prop) });
  }

  /** Puts the page's own styles back, except where the page has written new ones since. */
  function restore(el: StyledElement): void {
    const props = saved.get(el);
    if (!props) return;
    saved.delete(el);
    for (const [prop, was] of props) {
      if (el.style.getPropertyValue(prop) !== was.ours) continue;
      if (was.value) el.style.setProperty(prop, was.value, was.priority);
      else el.style.removeProperty(prop);
    }
    if (el.getAttribute('style') === '') el.removeAttribute('style');
  }

  function collect(start: Element | ShadowRoot, out: Element[]): void {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT, (node) =>
      isOwnElement(node as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    );
    const visit = (el: Element) => {
      out.push(el);
      const shadow = shadowOf(el);
      if (!shadow) return;
      observe(shadow);
      collect(shadow, out);
    };
    if (start instanceof Element) {
      if (isOwnElement(start)) return;
      visit(start);
    }
    for (let el = walker.nextNode(); el; el = walker.nextNode()) visit(el as Element);
  }

  interface Fit {
    el: StyledElement;
    plan: FitPlan;
    before: DOMRect;
    /** Placed by a script: `plan` is already exact. */
    exact: boolean;
  }

  /**
   * Whether the box is a layer laid over the page to put menus and dialogs in. Not told apart from
   * a page whose whole interface is one fixed box unless something gives it away.
   */
  function isLayer(el: Element, position: string, isNew: boolean): 'no' | 'layer' | 'thin' {
    const rect = el.getBoundingClientRect();
    if (Math.abs(rect.left) > 1 || Math.abs(rect.width - windowWidth()) > 1) return 'no';
    if (rect.height < 1) return 'thin';
    if (position !== 'fixed' || rect.top > 1 || rect.height < window.innerHeight - 1) return 'no';
    const { pointerEvents, visibility } = getComputedStyle(el);
    return pointerEvents === 'none' || visibility === 'hidden' || (interacted && isNew)
      ? 'layer'
      : 'no';
  }

  function planFor(el: StyledElement, position: string): Fit | null {
    const map = el.computedStyleMap();
    const value = (prop: string) => String(map.get(prop) ?? 'auto');
    const box = {
      left: value('left'),
      right: value('right'),
      width: value('width'),
      minWidth: value('min-width'),
      maxWidth: value('max-width'),
    };
    const before = el.getBoundingClientRect();
    const W = windowWidth();
    if (layers.has(el)) {
      const contentWidth = value('box-sizing') === 'content-box';
      const plan = planLayer(
        { ...box, paddingLeft: value('padding-left') },
        contentWidth,
        inset,
        W,
      );
      return { el, plan, before, exact: true };
    }
    if (!isScriptPlaced(el.style, box.left) || before.width >= W - 1) {
      return { el, plan: planWindowBox(box, inset, W), before, exact: false };
    }
    if (
      before.width === 0 ||
      (position === 'fixed' && el.matches('[popover]:not(:popover-open)'))
    ) {
      return null;
    }
    const shift = shiftForScriptPlaced(before, inset, W);
    if (shift === 0) return null;
    const left = box.left === 'auto' ? `${before.left}px` : box.left;
    return { el, plan: { left: `calc(${left} + ${shift}px)` }, before, exact: true };
  }

  /** Keeps a corrected box inside the window when its own px sizes made it stick out. */
  function keepInside(fits: Fit[]): void {
    const W = windowWidth();
    const late: [StyledElement, string, string][] = [];
    for (const { el, plan, before, exact } of fits) {
      if (exact || before.width === 0 || before.right > W + 1) continue;
      const now = el.getBoundingClientRect();
      const over = now.right - W;
      if (over <= 1) continue;
      const room = Math.max(0, now.left - inset);
      const back = Math.min(over, room);
      if (back > 0 && plan.left) late.push([el, 'left', `calc(${plan.left} - ${back}px)`]);
      if (over - back > 1) {
        const width = now.width - (over - back) - chromeWidth(getComputedStyle(el));
        late.push([el, 'max-width', `${width}px`], [el, 'min-width', '0px']);
      }
    }
    for (const [el, prop, value] of late) write(el, prop, value);
  }

  // A click or scroll can trigger another scan in the middle of a drawer's movement.
  // Taking its target away even briefly would cancel that transition and snap to the end.
  function moving(el: StyledElement): boolean {
    const props = saved.get(el);
    if (!props || touched.has(el) || isOverwritten(el)) return false;
    const transition = el
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSTransition &&
          props.has(animation.transitionProperty) &&
          (animation.playState === 'running' || animation.playState === 'paused'),
      );
    if (!transition) return false;
    if (!deferred.has(transition)) {
      deferred.add(transition);
      const retry = () => {
        if (inset && el.isConnected) scheduleFullScan();
      };
      void transition.finished.then(retry, retry);
    }
    return true;
  }

  type Holds = Map<StyledElement, { prop: string; value: string; priority: string }[]>;

  // Removing a transition-property cancels unrelated transitions already in flight. Zero
  // timing for the measurement only prevents the new layout writes from animating.
  function holdTransitions(elements: Iterable<StyledElement>): Holds {
    const held: Holds = new Map();
    for (const el of elements) {
      const s = getComputedStyle(el);
      if (
        !MOVES_SIDEWAYS.test(s.transitionProperty) ||
        !/[1-9]/.test(s.transitionDuration + s.transitionDelay)
      )
        continue;
      held.set(
        el,
        ['transition-duration', 'transition-delay'].map((prop) => ({
          prop,
          value: el.style.getPropertyValue(prop),
          priority: el.style.getPropertyPriority(prop),
        })),
      );
    }
    for (const [el, props] of held) {
      for (const { prop } of props) el.style.setProperty(prop, '0s', 'important');
    }
    return held;
  }

  /** `remeasure`: what in-flow boxes were given is taken back too, to be worked out again after this. */
  function fitAgainstWindow(elements: Iterable<Element>, remeasure: boolean): void {
    const dockMoved = fittedInset !== inset;
    if (remeasure) fittedInset = inset;
    const boxes = new Map<StyledElement, string>();
    for (const el of elements) {
      const position = getComputedStyle(el).position;
      const candidate = position === 'fixed' || position === 'absolute';
      if (
        !el.isConnected ||
        !candidate ||
        !('style' in el) ||
        !isAgainstWindow(el, position, layers)
      ) {
        const known = el as StyledElement;
        const wasAgainstWindow = againstWindow.delete(known);
        layers.delete(known);
        thinLayers.delete(known);
        if (!el.isConnected) saved.delete(known);
        else if (wasAgainstWindow || remeasure) restore(known);
        continue;
      }
      const box = el as StyledElement;
      if (!dockMoved && moving(box)) continue;
      if (thinLayers.has(box)) {
        const verdict = isLayer(box, position, !againstWindow.has(box));
        if (verdict !== 'thin') {
          thinLayers.delete(box);
          if (verdict === 'no') {
            layers.delete(box);
            restore(box);
          }
        }
      } else if (!layers.has(box)) {
        const verdict = isLayer(box, position, !againstWindow.has(box));
        if (verdict !== 'no') {
          layers.add(box);
          if (verdict === 'thin') thinLayers.add(box);
        }
      }
      boxes.set(box, position);
    }
    if (boxes.size === 0) return;

    const held = holdTransitions(boxes.keys());
    const old = new Map<StyledElement, Map<string, SavedStyle>>();
    for (const el of boxes.keys()) {
      const previous = saved.get(el);
      if (!dockMoved && previous && held.has(el)) old.set(el, previous);
      restore(el);
    }

    const fits: Fit[] = [];
    for (const [el, position] of boxes) {
      againstWindow.add(el);
      const fit = planFor(el, position);
      if (fit) fits.push(fit);
    }
    for (const { el, plan } of fits) {
      for (const [prop, value] of Object.entries(plan)) write(el, prop, value);
    }
    keepInside(fits);
    if (fits.some((f) => f.before.width >= windowWidth() / 2)) pageTold = false;

    release(held, old);
  }

  /** Lets transitions run again; a box the page itself moved (a drawer) still slides to its place. */
  function release(
    held: Holds,
    old: Map<StyledElement, Map<string, SavedStyle>> = new Map(),
  ): void {
    if (held.size === 0) return;
    const sliding: [StyledElement, Map<string, SavedStyle>][] = [];
    for (const [el, was] of old) {
      const now = saved.get(el);
      if (!now || [...now].every(([prop, s]) => was.get(prop)?.ours === s.ours)) continue;
      sliding.push([el, new Map(now)]);
      for (const [prop, s] of was) {
        if (now.has(prop)) el.style.setProperty(prop, s.ours, 'important');
      }
    }
    for (const el of held.keys()) void getComputedStyle(el).left;
    for (const [el, props] of held) {
      for (const { prop, value, priority } of props) {
        if (value) el.style.setProperty(prop, value, priority);
        else el.style.removeProperty(prop);
      }
      if (el.getAttribute('style') === '') el.removeAttribute('style');
    }
    for (const [el] of sliding) void getComputedStyle(el).left;
    for (const [el, target] of sliding) {
      for (const [prop, s] of target) el.style.setProperty(prop, s.ours, 'important');
    }
  }

  /** A cross-origin cap can be fixed, viewport-relative, or the smaller of the two.
   * The difference between a centred row's minimum and its wrapper's minimum gives
   * its gutters even when the row fits by using up the space reserved for them. */
  function centeredLimit(
    el: StyledElement,
    rect: DOMRect,
    W: number,
    style: CSSStyleDeclaration,
  ): number | undefined {
    const room = W - inset;
    const cap = Number.parseFloat(style.maxWidth);
    if (!style.maxWidth.endsWith('px') || cap > W + 1 || againstWindow.has(el)) return;
    const props = el.computedStyleMap();
    if (String(props.get('margin-left')) !== 'auto' || String(props.get('margin-right')) !== 'auto')
      return;
    const min = Number.parseFloat(style.minWidth);
    if (min > 0 && style.minWidth.endsWith('px')) {
      for (let p = flatParent(el); p && p !== root; p = flatParent(p)) {
        const outer = getComputedStyle(p).minWidth;
        const gutters = Number.parseFloat(outer) - min;
        if (outer.endsWith('px') && gutters > 0 && cap + gutters <= W + 1) {
          return Math.max(min, room - gutters);
        }
      }
    }
    if (rect.width <= room + 1) return;
    // width: calc(100vw - gutters) with a *fixed* max-width. The typed width
    // before clamping, where available, is a tighter estimate of the gutters.
    const width = props.get('width');
    if (
      width instanceof CSSUnitValue &&
      width.unit === 'px' &&
      width.value > cap &&
      width.value <= W
    )
      return width.value - inset;
    return room;
  }

  /** In-flow boxes held wider than their room by a stylesheet we could not rewrite. */
  function fitWidthLimits(all: Element[]): void {
    const W = windowWidth();
    const room = W - inset;
    const wide: [StyledElement, 'min-width' | 'max-width', number][] = [];
    for (const el of all) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || rect.width > W + 1 || !('style' in el)) continue;
      const overflow = rect.right > W + 1 && rect.width > room + 1;
      const centered = Math.abs(rect.left - inset - Math.max(0, (room - rect.width) / 2)) <= 1;
      if (!overflow && !centered) continue;
      const box = el as StyledElement;
      const style = getComputedStyle(el);
      const byMinWidth = overflow && Math.abs(Number.parseFloat(style.minWidth) - rect.width) <= 1;
      const byContent =
        overflow && style.minWidth === 'auto' && rect.left < inset - 1 && isFlexItem(el);
      const limit =
        centered && !byMinWidth && !byContent ? centeredLimit(box, rect, W, style) : undefined;
      if (!byMinWidth && !byContent && (limit === undefined || limit >= rect.width - 1)) continue;
      if (!hasVisibleOverflowToBody(el)) continue;
      if (limit !== undefined) wide.push([box, 'max-width', limit]);
      else wide.push([box, 'min-width', byMinWidth ? W - rect.left : 0]);
    }
    for (const [el, property, width] of wide) write(el, property, `${width}px`);
  }

  /**
   * Single-row flex containers whose shrinkable children spill under the dock or past the
   * window because `min-width` (often raised for `window.innerWidth`) stops them shrinking.
   * Each child fits individually, so `fitWidthLimits` skips them; relaxing the flexible child
   * lets the row keep following the dock edge smoothly even during a drag.
   */
  function fitFlexRows(all: Element[]): void {
    const W = windowWidth();
    const room = W - inset;
    const relax: [StyledElement, number][] = [];
    for (const el of all) {
      if (againstWindow.has(el as StyledElement) || !('style' in el)) continue;
      const elStyle = getComputedStyle(el);
      if (
        (elStyle.display !== 'flex' && elStyle.display !== 'inline-flex') ||
        (elStyle.flexDirection !== 'row' && elStyle.flexDirection !== 'row-reverse') ||
        elStyle.flexWrap !== 'nowrap' ||
        elStyle.overflowX !== 'visible'
      ) {
        continue;
      }
      const elRect = el.getBoundingClientRect();
      if (elRect.width < 120 || elRect.width > room + 1 || !hasVisibleOverflowToBody(el)) continue;

      let minLeft = Number.POSITIVE_INFINITY;
      let maxRight = Number.NEGATIVE_INFINITY;
      let minBorderLeft = Number.POSITIVE_INFINITY;
      let maxBorderRight = Number.NEGATIVE_INFINITY;
      let hasNegativeMargin = false;
      const candidates: { el: StyledElement; grow: number; minW: number; pinned: boolean }[] = [];
      for (const child of el.children) {
        if (isOwnElement(child) || !('style' in child)) continue;
        const cs = getComputedStyle(child);
        if (cs.position === 'fixed' || cs.position === 'absolute') continue;
        const r = child.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const ml = Number.parseFloat(cs.marginLeft) || 0;
        const mr = Number.parseFloat(cs.marginRight) || 0;
        if (ml < -1 || mr < -1) {
          hasNegativeMargin = true;
          break;
        }
        minLeft = Math.min(minLeft, r.left - ml);
        maxRight = Math.max(maxRight, r.right + mr);
        minBorderLeft = Math.min(minBorderLeft, r.left);
        maxBorderRight = Math.max(maxBorderRight, r.right);
        const shrink = Number.parseFloat(cs.flexShrink) || 0;
        if (shrink <= 0) continue;
        const grow = Number.parseFloat(cs.flexGrow) || 0;
        if (cs.minWidth === 'auto') {
          candidates.push({
            el: child as StyledElement,
            grow,
            minW: r.width - chromeWidth(cs),
            pinned: false,
          });
        } else if (cs.minWidth.endsWith('px')) {
          const minW = Number.parseFloat(cs.minWidth);
          if (minW > 0 && Math.abs(r.width - chromeWidth(cs) - minW) <= 1) {
            candidates.push({ el: child as StyledElement, grow, minW, pinned: true });
          }
        }
      }
      if (hasNegativeMargin || !Number.isFinite(minLeft) || candidates.length === 0) continue;
      const span = maxRight - minLeft;
      const overLeft = Math.max(0, inset - minBorderLeft);
      const overRight = Math.max(0, maxBorderRight - W);
      if ((overLeft <= 1 && overRight <= 1) || span > W + 1) continue;
      const available =
        elRect.width -
        (Number.parseFloat(elStyle.paddingLeft) || 0) -
        (Number.parseFloat(elStyle.paddingRight) || 0) -
        (Number.parseFloat(elStyle.borderLeftWidth) || 0) -
        (Number.parseFloat(elStyle.borderRightWidth) || 0);
      const excess = span - available;
      if (excess <= 1) continue;

      candidates.sort((a, b) => {
        if (a.grow > 0 !== b.grow > 0) return a.grow > 0 ? -1 : 1;
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.minW - a.minW;
      });
      // Lower min-width only by the overflow amount so a sibling with a wide `flex-basis`
      // (like YouTube's sidebar) stays at its minimum instead of squeezing the main column.
      let remaining = excess;
      for (const item of candidates) {
        if (remaining <= 0) break;
        const cut = Math.min(item.minW, remaining);
        const nextMinW = Math.max(0, Math.floor((item.minW - cut) * 100) / 100);
        relax.push([item.el, nextMinW]);
        remaining -= cut;
      }
    }
    for (const [el, minW] of relax) write(el, 'min-width', `${minW}px`);
  }

  /** In-flow boxes as wide as the window: `width: 100vw`, or pulled out with negative margins. */
  function fitFullBleed(all: Element[]): void {
    const W = windowWidth();
    const isWindowWide = (width: number) =>
      Math.abs(width - W) <= 1 || Math.abs(width - window.innerWidth) <= 1;
    for (let pass = 0; pass < 3; pass++) {
      const wide: [StyledElement, CSSStyleDeclaration, DOMRect][] = [];
      let outer: Element | null = null;
      for (const el of all) {
        if (outer?.contains(el) || !('style' in el)) continue;
        const rect = el.getBoundingClientRect();
        if (!isWindowWide(rect.width) || rect.left < -1 || rect.left > inset + 1) continue;
        if (againstWindow.has(el as StyledElement)) continue;
        outer = el;
        wide.push([el as StyledElement, getComputedStyle(el), rect]);
      }
      if (wide.length === 0) return;
      for (const [el, s] of wide) {
        const specified = String(el.computedStyleMap().get('width'));
        if (specified !== 'auto' && isWindowWide(Number.parseFloat(s.width))) {
          write(el, 'width', `${Number.parseFloat(s.width) - inset}px`);
        }
        if (isWindowWide(Number.parseFloat(s.minWidth))) write(el, 'min-width', '0px');
      }
      const margins = wide.map(([el, s]) => ({
        el,
        rect: el.getBoundingClientRect(),
        left: Number.parseFloat(s.marginLeft) || 0,
        right: Number.parseFloat(s.marginRight) || 0,
      }));
      for (const { el, rect, left, right } of margins) {
        if (Math.abs(inset - rect.left) > 1) {
          write(el, 'margin-left', `${left + inset - rect.left}px`);
        }
        const over = el.getBoundingClientRect().right - W;
        if (over > 1) write(el, 'margin-right', `${right + over}px`);
      }
    }
  }

  /**
   * Whether a side bar of the page itself lies over its content. The page's script then laid the
   * bar out for the whole window while its stylesheets, rewritten, made room for a narrow one.
   */
  function ownBarCoversContent(): boolean {
    const height = window.innerHeight;
    for (const el of againstWindow) {
      const bar = el.getBoundingClientRect();
      if (Math.abs(bar.left - inset) > 1 || bar.height < height * 0.6) continue;
      if (bar.width < 40 || bar.width > (windowWidth() - inset) / 2) continue;
      if (getComputedStyle(el).position !== 'fixed') continue;
      const covered = new Set<Element>();
      for (const across of [0.25, 0.5, 0.75, 0.98]) {
        for (let y = height * 0.05; y < height; y += height * 0.05) {
          const stack = document.elementsFromPoint(bar.left + bar.width * across, y);
          if (!stack[0] || !el.contains(stack[0])) continue;
          for (const under of stack) {
            if (!el.contains(under) && !under.contains(el) && hasOwnText(under)) covered.add(under);
          }
        }
      }
      if (covered.size >= 3) return true;
    }
    return false;
  }

  function applyRootInset(): void {
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets.push(sheet);
    if (Math.abs(Number.parseFloat(getComputedStyle(root).paddingLeft) - inset) > 1) {
      write(root, 'padding-left', `${inset}px`);
    }
  }

  function takeRecords(): void {
    for (const record of observer.takeRecords()) note(record);
  }

  function run(): void {
    cancelAnimationFrame(frame);
    frame = 0;
    if (inset === 0) return;
    takeRecords();
    applyRootInset();
    const elements: Element[] = [];
    for (const el of added) if (el.isConnected) collect(el, elements);
    sheets.update([document, ...unreadRoots], inset, windowWidth());
    unreadRoots.clear();
    const candidates = new Set<Element>(elements);
    for (const el of touched) {
      candidates.add(el);
      for (const known of againstWindow) if (el.contains(known)) candidates.add(known);
    }
    added.clear();
    fitAgainstWindow(candidates, false);
    if (elements.length) fitWidthLimits(elements);
    touched.clear();
    observer.takeRecords();
  }

  function fullScan(): void {
    clearTimeout(fullTimer);
    fullTimer = undefined;
    cancelAnimationFrame(scanFrame);
    scanFrame = 0;
    if (inset === 0) return;
    const start = performance.now();
    takeRecords();
    added.clear();
    touched.clear();
    applyRootInset();
    for (const node of roots) {
      if (node instanceof ShadowRoot && !node.isConnected) roots.delete(node);
    }
    const all: Element[] = [];
    collect(root, all);
    const body = all.indexOf(root);
    if (body >= 0) all.splice(body, 1);
    for (const el of againstWindow) if (!el.isConnected) againstWindow.delete(el);
    for (const el of layers) if (!el.isConnected) layers.delete(el);
    sheets.update(roots, inset, windowWidth(), true);
    unreadRoots.clear();
    fitAgainstWindow(all, true);
    fitFullBleed(all);
    fitWidthLimits(all);
    fitFlexRows(all);
    observer.takeRecords();
    lastScanEnd = performance.now();
    lastScanCost = lastScanEnd - start;
    if (!interacted && sheets.queriesChanged() && ownBarCoversContent()) {
      sheets.releaseQueries();
      fullScan();
    }
  }

  function scheduleFullScan(): void {
    if (fullTimer !== undefined) return;
    const delay = Math.max(FULL_SCAN_DELAY_MS, lastScanCost * FULL_SCAN_COST_FACTOR);
    fullTimer = setTimeout(fullScan, delay);
  }

  /** Before the next paint, unless the page keeps asking and each scan is costly. */
  function scanBeforePaint(): void {
    if (performance.now() - lastScanEnd < lastScanCost * 4) scheduleFullScan();
    else if (scanFrame === 0) scanFrame = requestAnimationFrame(fullScan);
  }

  function isOverwritten(el: StyledElement): boolean {
    const props = saved.get(el);
    if (!props) return false;
    return [...props].some(([prop, { ours }]) => el.style.getPropertyValue(prop) !== ours);
  }

  /** Returns how many elements the change may concern. */
  function note(record: MutationRecord): number {
    let size = 0;
    if (record.type === 'childList') {
      const within = record.target.getRootNode();
      if (record.target instanceof HTMLStyleElement) {
        if (within instanceof ShadowRoot) unreadRoots.add(within);
        return 1;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof Element) || isOwnElement(node)) continue;
        if (within instanceof ShadowRoot && node.matches('style, link')) unreadRoots.add(within);
        added.add(node);
        size += 1 + node.childElementCount * 4;
      }
      return size;
    }
    const target = record.target as StyledElement;
    if (isOwnElement(target)) return 0;
    // A component may report progress or accessibility state on the sliding box
    // itself. Leave its animation alone until it finishes, unless the page edits
    // the style or class directly (for example, to reverse the same slide).
    if (record.attributeName !== 'style' && record.attributeName !== 'class' && moving(target))
      return 0;
    touched.add(target);
    // A class high up can turn any descendant into a fixed box.
    if (record.attributeName !== 'style' && (target.firstElementChild || saved.has(target))) {
      scheduleFullScan();
    }
    // An in-flow box given a new size of its own can only be fitted by a full scan.
    if (!againstWindow.has(target) && isOverwritten(target)) scheduleFullScan();
    return 1;
  }

  const observer = new MutationObserver((records) => {
    let size = 0;
    for (const record of records) size += note(record);
    if (size === 0) return;
    // At once, so a menu is right in its first frame; big changes share the frame's own layout.
    const small = size < SMALL_CHANGE && document.readyState !== 'loading';
    if (small && runsThisFrame < RUNS_AT_ONCE_PER_FRAME) {
      if (runsThisFrame === 0) {
        requestAnimationFrame(() => {
          runsThisFrame = 0;
        });
      }
      runsThisFrame += 1;
      run();
    } else if (frame === 0) {
      frame = requestAnimationFrame(run);
    }
  });

  /** A page that assigns `document.adoptedStyleSheets` drops the root's padding and says nothing. */
  const rootSize = new ResizeObserver(() => {
    if (inset > 0) applyRootInset();
  });

  function observe(node: Document | ShadowRoot): void {
    if (roots.has(node)) return;
    roots.add(node);
    if (node instanceof ShadowRoot) unreadRoots.add(node);
    observer.observe(node, { childList: true, subtree: true, attributes: true });
  }

  function settle(): void {
    for (const timer of settleTimers) clearTimeout(timer);
    settleTimers = SETTLE_SCANS_MS.map((delay) =>
      setTimeout(() => {
        fullScan();
        // Menus close when the window is resized.
        if (!interacted) tellPage();
      }, delay),
    );
  }

  /** Scripts that sized something from its container measure again on `resize`. */
  function tellPage(): void {
    if (pageTold || document.readyState !== 'complete') return;
    pageTold = true;
    window.dispatchEvent(new Event('resize'));
  }

  const onLoad = (e: Event) => {
    // A stylesheet arrived: settle the page again before it is painted.
    if (e.target instanceof HTMLLinkElement && e.target.sheet) scanBeforePaint();
  };
  const onInteraction = () => {
    interacted = true;
  };
  const onResize = (e: Event) => {
    if (e.isTrusted) scheduleFullScan();
  };

  function show(next: number): void {
    const width = Math.round(next * 100) / 100;
    if (width === inset || width <= 0) return;
    const first = inset === 0;
    inset = width;
    sheet.replaceSync(`@media screen {
      :root:root:root:root {
        padding-left: ${width}px !important;
        box-sizing: border-box !important;
        width: auto !important;
        min-width: 0 !important;
        max-width: none !important;
      }
      ::backdrop { left: ${width}px !important; }
    }`);
    pageTold = document.readyState !== 'complete';
    if (first) {
      observe(document);
      rootSize.observe(root);
      document.addEventListener('load', onLoad, true);
      document.addEventListener('DOMContentLoaded', settle);
      window.addEventListener('load', settle);
      window.addEventListener('resize', onResize);
      document.addEventListener('scrollend', scheduleFullScan, true);
      document.addEventListener('click', scheduleFullScan, true);
      document.addEventListener('pointerdown', onInteraction, true);
      document.addEventListener('keydown', onInteraction, true);
    } else if (lastScanCost > CHEAP_SCAN_MS) {
      applyRootInset();
      clearTimeout(fullTimer);
      fullTimer = setTimeout(() => {
        fullScan();
        tellPage();
      }, DRAG_PAUSE_MS);
      return;
    }
    fullScan();
    if (document.readyState === 'loading') return;
    if (first) settle();
    else tellPage();
  }

  function hide(): void {
    if (inset === 0) return;
    inset = 0;
    fittedInset = 0;
    observer.disconnect();
    const held = holdTransitions(saved.keys());
    rootSize.disconnect();
    roots.clear();
    unreadRoots.clear();
    sheets.reset();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(scanFrame);
    frame = 0;
    scanFrame = 0;
    clearTimeout(fullTimer);
    fullTimer = undefined;
    for (const timer of settleTimers) clearTimeout(timer);
    settleTimers = [];
    document.removeEventListener('load', onLoad, true);
    document.removeEventListener('DOMContentLoaded', settle);
    window.removeEventListener('load', settle);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('scrollend', scheduleFullScan, true);
    document.removeEventListener('click', scheduleFullScan, true);
    document.removeEventListener('pointerdown', onInteraction, true);
    document.removeEventListener('keydown', onInteraction, true);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
    for (const el of [...saved.keys()]) restore(el);
    release(held);
    againstWindow.clear();
    layers.clear();
    interacted = false;
    pageTold = false;
    tellPage();
  }

  return { show, hide };
}
