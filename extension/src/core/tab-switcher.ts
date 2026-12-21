export interface TabSwitcherItem {
  id: number;
  title: string;
  url: string;
}

export interface TabSwitcherResponse {
  items: TabSwitcherItem[];
  selectedIndex: number;
  accentHex?: string;
}

/** Records a tab activation at the front (index 0) of the window's MRU list. */
export function recordMruTab(current: readonly number[], tabId: number, maxSize = 24): number[] {
  const next = [tabId, ...current.filter((id) => id !== tabId)];
  return next.slice(0, maxSize);
}

/** Removes a closed tab ID from the window's MRU list. */
export function removeMruTab(current: readonly number[], tabId: number): number[] {
  return current.filter((id) => id !== tabId);
}

/**
 * Orders open tabs in MRU order (most recently used first), appending any tabs not yet seen
 * in `mruIds` in their natural tab-strip order, capped at `limit`.
 */
export function orderTabsByMru<T extends { id?: number }>(
  tabs: readonly T[],
  mruIds: readonly number[],
  limit = 6,
): T[] {
  const byId = new Map<number, T>();
  for (const t of tabs) {
    if (t.id !== undefined) byId.set(t.id, t);
  }
  const ordered: T[] = [];
  const seen = new Set<number>();

  for (const id of mruIds) {
    const t = byId.get(id);
    if (t && !seen.has(id)) {
      ordered.push(t);
      seen.add(id);
    }
  }
  for (const t of tabs) {
    if (t.id !== undefined && !seen.has(t.id)) {
      ordered.push(t);
      seen.add(t.id);
    }
  }
  return ordered.slice(0, Math.max(0, limit));
}

/** Computes initial or stepped selection index with wrap-around. */
export function stepSwitcherIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}

interface SeedableTab {
  id?: number;
  windowId?: number;
  active?: boolean;
  lastAccessed?: number;
}

/**
 * Rebuilds per-window MRU lists from `tab.lastAccessed` after a Service Worker cold start, when the
 * in-memory history recorded by `onActivated` has been lost. The active tab always comes first.
 */
export function seedMruFromTabs(tabs: readonly SeedableTab[], maxSize = 24): Map<number, number[]> {
  const byWindow = new Map<number, SeedableTab[]>();
  for (const t of tabs) {
    if (t.id === undefined || t.windowId === undefined) continue;
    const list = byWindow.get(t.windowId) ?? [];
    list.push(t);
    byWindow.set(t.windowId, list);
  }
  const result = new Map<number, number[]>();
  for (const [windowId, list] of byWindow) {
    const ordered = [...list].sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
    });
    result.set(
      windowId,
      ordered.slice(0, maxSize).map((t) => t.id as number),
    );
  }
  return result;
}

/**
 * Merges a seeded MRU list behind activations already recorded live (events that raced ahead of
 * the async seed), keeping the live order authoritative.
 */
export function mergeMru(
  live: readonly number[],
  seeded: readonly number[],
  maxSize = 24,
): number[] {
  const seen = new Set(live);
  return [...live, ...seeded.filter((id) => !seen.has(id))].slice(0, maxSize);
}

/** Most tabs the hotkey switcher shows; one per digit key 1–9. */
export const HOTKEY_SWITCHER_LIMIT = 9;

/** What a key press while the switcher is open asks for. */
export type SwitcherKeyAction =
  | { type: 'step'; delta: 1 | -1 }
  | { type: 'pick'; index: number }
  | { type: 'commit' }
  | { type: 'cancel' };

export interface SwitcherKeyEvent {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/**
 * Maps a keydown while the switcher is open to an action. `Tab` steps like the hotkey itself
 * (a hotkey bound to Ctrl+Tab normally arrives as a browser command and never reaches the page;
 * this covers the case where it does). Digits use `code` so Shift or a JIS layout cannot turn
 * them into symbols.
 */
export function switcherKeyDown(e: SwitcherKeyEvent): SwitcherKeyAction | null {
  if (e.key === 'Tab') return { type: 'step', delta: e.shiftKey ? -1 : 1 };
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') return { type: 'step', delta: 1 };
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') return { type: 'step', delta: -1 };
  if (e.key === 'Enter' || e.key === ' ') return { type: 'commit' };
  if (e.key === 'Escape') return { type: 'cancel' };
  const digit = /^Digit([1-9])$/.exec(e.code) ?? /^Numpad([1-9])$/.exec(e.code);
  if (digit) return { type: 'pick', index: Number(digit[1]) - 1 };
  return null;
}

/** True when no hotkey modifier (Control, Alt/Option, Command) is held during this event. */
export function noHotkeyModifierHeld(e: Pick<SwitcherKeyEvent, 'ctrlKey' | 'altKey' | 'metaKey'>) {
  return !e.ctrlKey && !e.altKey && !e.metaKey;
}

/** True when a keyup leaves no hotkey modifier held: the switcher commits. */
export function switcherModifiersReleased(e: SwitcherKeyEvent): boolean {
  const isModifier = e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta';
  return isModifier && noHotkeyModifierHeld(e);
}

/**
 * Everything that can happen to an open switcher. The Service Worker owns the one copy of the
 * state and applies these in the order they arrive, wherever they came from (a browser command,
 * the page under the switcher, or the switcher's own view).
 */
export type SwitcherEvent =
  | { type: 'loaded'; data: TabSwitcherResponse }
  | { type: 'step'; delta: number }
  | { type: 'pick'; index: number }
  | { type: 'commit' }
  | { type: 'cancel' };

export type SwitcherOutcome = { type: 'switch'; tabId: number } | { type: 'cancel' };

export interface SwitcherState {
  /** `null` until the list has loaded. */
  items: TabSwitcherItem[] | null;
  selectedIndex: number;
  accentHex?: string;
  /** Steps taken before the list loaded. */
  pendingDelta: number;
  /** Committed (modifier released, Enter) before the list loaded. */
  pendingCommit: boolean;
  /** A digit pressed before the list loaded. */
  pendingPick: number | null;
  outcome: SwitcherOutcome | null;
}

export function initialSwitcherState(): SwitcherState {
  return {
    items: null,
    selectedIndex: 0,
    pendingDelta: 0,
    pendingCommit: false,
    pendingPick: null,
    outcome: null,
  };
}

function settle(state: SwitcherState, index: number): SwitcherOutcome {
  const target = state.items?.[index];
  return target ? { type: 'switch', tabId: target.id } : { type: 'cancel' };
}

/** Applies one event. Once the switcher has an outcome, later events change nothing. */
export function reduceSwitcher(state: SwitcherState, event: SwitcherEvent): SwitcherState {
  if (state.outcome) return state;
  switch (event.type) {
    case 'loaded': {
      const items = event.data.items;
      const selectedIndex =
        items.length > 0
          ? stepSwitcherIndex(event.data.selectedIndex, state.pendingDelta, items.length)
          : 0;
      const next: SwitcherState = {
        ...state,
        items,
        selectedIndex,
        accentHex: event.data.accentHex,
        pendingDelta: 0,
      };
      if (items.length === 0) return { ...next, outcome: { type: 'cancel' } };
      if (state.pendingPick !== null && state.pendingPick < items.length) {
        return reduceSwitcher(next, { type: 'pick', index: state.pendingPick });
      }
      if (state.pendingCommit) return { ...next, outcome: settle(next, selectedIndex) };
      return next;
    }
    case 'step':
      if (!state.items) return { ...state, pendingDelta: state.pendingDelta + event.delta };
      return {
        ...state,
        selectedIndex: stepSwitcherIndex(state.selectedIndex, event.delta, state.items.length),
      };
    case 'pick':
      if (!state.items) return { ...state, pendingPick: event.index };
      if (event.index < 0 || event.index >= state.items.length) return state;
      return { ...state, selectedIndex: event.index, outcome: settle(state, event.index) };
    case 'commit':
      if (!state.items) return { ...state, pendingCommit: true };
      return { ...state, outcome: settle(state, state.selectedIndex) };
    case 'cancel':
      return { ...state, outcome: { type: 'cancel' } };
  }
}

export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Size of the switcher window for `count` cards (card 152px, gap 10px, padding 2×20px), never
 * wider than the browser window it opens over: a window that does not fit gets its bounds
 * rejected and opens at a default size without focus. Cards shrink to fit instead.
 */
export function switcherWindowSize(
  count: number,
  maxWidth = Number.POSITIVE_INFINITY,
): { width: number; height: number } {
  const cards = Math.max(1, Math.min(count, HOTKEY_SWITCHER_LIMIT));
  return { width: Math.round(Math.min(cards * 162 + 40, maxWidth - 40)), height: 236 };
}

/** Centers a window of `size` over `origin`, rounded to whole pixels. */
export function centerOver(
  origin: WindowBounds,
  size: { width: number; height: number },
): WindowBounds {
  return {
    left: Math.round(origin.left + (origin.width - size.width) / 2),
    top: Math.round(origin.top + (origin.height - size.height) / 2.6),
    width: size.width,
    height: size.height,
  };
}

/** Port name the switcher view uses to talk to the Service Worker. */
export const TAB_SWITCHER_PORT = 'arcline:tab-switcher';

/** Where the switcher view is shown: in a frame inside the page, or in its own small window. */
export type SwitcherSurface = 'frame' | 'window';

/** Service Worker → switcher view. */
export type SwitcherToView = {
  type: 'render';
  items: TabSwitcherItem[];
  selectedIndex: number;
  accentHex?: string;
};

/**
 * Input the page or the view forwards: a key action, the hotkey modifier going up (`release`),
 * or focus moving elsewhere (`dismiss`: close without pulling focus back).
 */
export type SwitcherInput = SwitcherKeyAction | { type: 'release' } | { type: 'dismiss' };

/** Switcher view → Service Worker. The first message names the session from the view's URL. */
export type SwitcherFromView =
  | { type: 'hello'; session: string }
  | { type: 'input'; input: SwitcherInput };

/** Checks input that crossed a message boundary (from the page or the view). */
export function isSwitcherInput(v: unknown): v is SwitcherInput {
  if (!v || typeof v !== 'object') return false;
  const o = v as { type?: unknown; delta?: unknown; index?: unknown };
  switch (o.type) {
    case 'step':
      return o.delta === 1 || o.delta === -1;
    case 'pick':
      return typeof o.index === 'number' && Number.isInteger(o.index) && o.index >= 0;
    case 'commit':
    case 'cancel':
    case 'release':
    case 'dismiss':
      return true;
    default:
      return false;
  }
}
