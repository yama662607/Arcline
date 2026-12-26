export interface TabSwitcherItem {
  id: number;
  title: string;
  url: string;
  /** Color of the Space the tab belongs to, shown on cards in the "recent" row. */
  spaceColor?: string;
}

/**
 * One row of the switcher. The first row holds the window's tabs in the order they were last
 * used, across Spaces; each later row holds one Space's open tabs, in the same order.
 */
export interface TabSwitcherRow {
  kind: 'recent' | 'space';
  /** The Space's name; empty for the recent row (the view labels it). */
  title: string;
  color?: string;
  /** The Space shown in the sidebar right now. */
  current?: boolean;
  items: TabSwitcherItem[];
}

export interface TabSwitcherResponse {
  rows: TabSwitcherRow[];
  row: number;
  col: number;
  /** The tab in front when the switcher opened: moving into a row skips it. */
  activeTabId?: number;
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

export interface SwitcherTabInput {
  id: number;
  title: string;
  url: string;
  /** The Space the tab belongs to; none for a Favorite or a tab outside every Space. */
  spaceId?: string;
}

export interface SwitcherSpaceInput {
  id: string;
  title: string;
  color: string;
}

/**
 * The switcher's rows: first every tab in the order last used (with its Space's color), then
 * one row per Space that has open tabs, in sidebar order, each in the order last used.
 */
export function buildSwitcherRows(input: {
  tabs: readonly SwitcherTabInput[];
  mruIds: readonly number[];
  spaces: readonly SwitcherSpaceInput[];
  currentSpaceId?: string;
  limit: number;
}): TabSwitcherRow[] {
  const colorOf = new Map(input.spaces.map((sp) => [sp.id, sp.color]));
  const item = (t: SwitcherTabInput): TabSwitcherItem => {
    const spaceColor = t.spaceId ? colorOf.get(t.spaceId) : undefined;
    return { id: t.id, title: t.title, url: t.url, ...(spaceColor ? { spaceColor } : {}) };
  };
  const rows: TabSwitcherRow[] = [
    {
      kind: 'recent',
      title: '',
      items: orderTabsByMru(input.tabs, input.mruIds, input.limit).map(item),
    },
  ];
  for (const sp of input.spaces) {
    const own = input.tabs.filter((t) => t.spaceId === sp.id);
    if (own.length === 0) continue;
    rows.push({
      kind: 'space',
      title: sp.title,
      color: sp.color,
      ...(sp.id === input.currentSpaceId ? { current: true } : {}),
      items: orderTabsByMru(own, input.mruIds, input.limit).map(item),
    });
  }
  return rows;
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

/** Most tabs one row of the hotkey switcher shows; one per digit key 1–9. */
export const HOTKEY_SWITCHER_LIMIT = 9;

/**
 * Directions a key can move the selection in. Right is older in time, left is newer; both go
 * around the row they are in. Next and back are the hotkey's own direction: at the end of a row
 * they go on into the next (or previous) row, so holding the hotkey walks every row in turn.
 */
export type SwitcherNav = 'next' | 'prev' | 'right' | 'left' | 'up' | 'down';
/**
 * Next and back come first: a key is kept by the first direction that lists it, so saves from
 * before they existed hand the hotkey letter and Tab over to them.
 */
export const SWITCHER_NAVS: readonly SwitcherNav[] = [
  'next',
  'prev',
  'right',
  'left',
  'up',
  'down',
];

/**
 * Keys that move the selection while the switcher is open, by direction. A key is a
 * `KeyboardEvent.code` (the physical key, so Option on a Mac or a non-Latin layout cannot change
 * it), with `Shift+` in front when Shift must be held. The hotkey's own modifier (Control, Option,
 * Command) is held the whole time and is not part of the key.
 */
export type SwitcherKeyBindings = Record<SwitcherNav, string[]>;

/**
 * Defaults. On macOS they include the Emacs keys every text field there already understands
 * (⌃F ⌃B ⌃N ⌃P) and the pair under the default hotkey ⌃Q (Q on, A back). Elsewhere Control
 * plus a letter is often a browser shortcut the page cannot keep (Ctrl+N, Ctrl+W), so only keys
 * that are safe to hold Control with.
 */
export function defaultSwitcherKeys(mac: boolean): SwitcherKeyBindings {
  if (mac) {
    return {
      next: ['KeyQ', 'Tab'],
      prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
      right: ['KeyF', 'ArrowRight'],
      left: ['KeyB', 'ArrowLeft'],
      down: ['KeyN', 'ArrowDown'],
      up: ['KeyP', 'ArrowUp'],
    };
  }
  return {
    next: ['Tab'],
    prev: ['Shift+Tab'],
    right: ['ArrowRight'],
    left: ['ArrowLeft'],
    down: ['ArrowDown'],
    up: ['ArrowUp'],
  };
}

/** Keys with a fixed meaning (Enter, Space, Esc, 1–9) cannot be bound to a direction. */
const BINDABLE_CODE_RE =
  /^(Key[A-Z]|Arrow(Up|Down|Left|Right)|Tab|Comma|Period|Semicolon|Quote|Slash|Backslash|Backquote|BracketLeft|BracketRight|Minus|Equal|Home|End|PageUp|PageDown|IntlRo|IntlYen)$/;
export const MAX_SWITCHER_KEYS_PER_NAV = 8;

/** True for a key token `switcherKeyToken` can produce and a direction can be bound to. */
export function isBindableSwitcherKey(token: string): boolean {
  const code = token.startsWith('Shift+') ? token.slice(6) : token;
  return BINDABLE_CODE_RE.test(code);
}

/**
 * Cleans stored bindings: drops unknown keys and a key already used by an earlier direction, and
 * fills a missing direction from the defaults. `null` means "use the defaults".
 */
export function sanitizeSwitcherKeys(raw: unknown, mac: boolean): SwitcherKeyBindings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const defaults = defaultSwitcherKeys(mac);
  const seen = new Set<string>();
  const result = {} as SwitcherKeyBindings;
  for (const nav of SWITCHER_NAVS) {
    const list = Array.isArray(obj[nav]) ? (obj[nav] as unknown[]) : defaults[nav];
    const keys: string[] = [];
    for (const k of list) {
      if (typeof k !== 'string' || !isBindableSwitcherKey(k) || seen.has(k)) continue;
      if (keys.length >= MAX_SWITCHER_KEYS_PER_NAV) break;
      seen.add(k);
      keys.push(k);
    }
    result[nav] = keys;
  }
  return result;
}

/** The bindings in effect: the user's own, or the defaults for this platform. */
export function resolveSwitcherKeys(
  stored: SwitcherKeyBindings | null | undefined,
  mac: boolean,
): SwitcherKeyBindings {
  return stored ?? defaultSwitcherKeys(mac);
}

/** What a key press while the switcher is open asks for. */
export type SwitcherKeyAction =
  | { type: 'advance'; delta: 1 | -1 }
  | { type: 'step'; delta: 1 | -1 }
  | { type: 'move'; delta: 1 | -1 }
  | { type: 'pick'; index: number }
  | { type: 'close' }
  | { type: 'commit' }
  | { type: 'cancel' };

export interface SwitcherKeyEvent {
  /** Held down and repeating. */
  repeat?: boolean;
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'CapsLock', 'Fn']);

/** The token a key press is matched (and recorded) as, or `null` for a bare modifier. */
export function switcherKeyToken(e: Pick<SwitcherKeyEvent, 'key' | 'code' | 'shiftKey'>) {
  if (!e.code || MODIFIER_KEYS.has(e.key)) return null;
  return e.shiftKey ? `Shift+${e.code}` : e.code;
}

const NAV_ACTION: Record<SwitcherNav, SwitcherKeyAction> = {
  next: { type: 'advance', delta: 1 },
  prev: { type: 'advance', delta: -1 },
  right: { type: 'step', delta: 1 },
  left: { type: 'step', delta: -1 },
  down: { type: 'move', delta: 1 },
  up: { type: 'move', delta: -1 },
};

/**
 * Maps a keydown while the switcher is open to an action. Enter and Space switch, Esc cancels,
 * 1–9 pick a card in the selected row (by `code`, so Shift or a JIS layout cannot turn them into
 * symbols); everything else comes from `bindings`.
 */
export function switcherKeyDown(
  e: SwitcherKeyEvent,
  bindings: SwitcherKeyBindings,
): SwitcherKeyAction | null {
  if (e.key === 'Enter' || e.code === 'Space') return { type: 'commit' };
  if (e.key === 'Escape') return { type: 'cancel' };
  // Closes the selected tab, as ⌫ or Delete would a selected item anywhere. One tab a press:
  // held down, the next card would slide in and close too.
  if (e.code === 'Backspace' || e.code === 'Delete') return e.repeat ? null : { type: 'close' };
  const digit = /^Digit([1-9])$/.exec(e.code) ?? /^Numpad([1-9])$/.exec(e.code);
  if (digit) return { type: 'pick', index: Number(digit[1]) - 1 };
  const token = switcherKeyToken(e);
  if (!token) return null;
  for (const nav of SWITCHER_NAVS) {
    if (bindings[nav].includes(token)) return NAV_ACTION[nav];
  }
  return null;
}

const KEY_LABELS: Record<string, string> = {
  ArrowRight: '→',
  ArrowLeft: '←',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

/** A key token for people: `Shift+KeyQ` → `⇧Q` (Mac) or `Shift+Q`. */
export function formatSwitcherKey(token: string, mac: boolean): string {
  const shift = token.startsWith('Shift+');
  const code = shift ? token.slice(6) : token;
  const name = KEY_LABELS[code] ?? code.replace(/^Key/, '');
  if (!shift) return name;
  return mac ? `⇧${name}` : `Shift+${name}`;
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
  | { type: 'advance'; delta: number }
  | { type: 'step'; delta: number }
  | { type: 'move'; delta: number }
  | { type: 'pick'; index: number }
  | { type: 'pickAt'; row: number; index: number }
  /** The tab was closed from the switcher: its cards go, the selection stays where it was. */
  | { type: 'closed'; tabId: number }
  | { type: 'commit' }
  | { type: 'cancel' };

export type SwitcherOutcome = { type: 'switch'; tabId: number } | { type: 'cancel' };

type PendingMove = { type: 'advance' | 'step' | 'move'; delta: number };

export interface SwitcherState {
  /** `null` until the list has loaded. */
  rows: TabSwitcherRow[] | null;
  row: number;
  col: number;
  /**
   * The column up and down aim for, like a text cursor: a shorter row in between does not lose
   * it. Set by every move along a row.
   */
  wantCol: number;
  activeTabId?: number;
  accentHex?: string;
  /** Moves made before the list loaded, replayed in order once it has. */
  pendingMoves: PendingMove[];
  /** Committed (modifier released, Enter) before the list loaded. */
  pendingCommit: boolean;
  /** A digit pressed before the list loaded. */
  pendingPick: number | null;
  outcome: SwitcherOutcome | null;
}

export function initialSwitcherState(): SwitcherState {
  return {
    rows: null,
    row: 0,
    col: 0,
    wantCol: 0,
    pendingMoves: [],
    pendingCommit: false,
    pendingPick: null,
    outcome: null,
  };
}

function settle(state: SwitcherState, col: number): SwitcherOutcome {
  const target = state.rows?.[state.row]?.items[col];
  return target ? { type: 'switch', tabId: target.id } : { type: 'cancel' };
}

/** Where the selection lands in a row it moves into: the most recent tab that is not in front. */
function applyMove(state: SwitcherState, move: PendingMove): SwitcherState {
  const rows = state.rows;
  if (!rows || rows.length === 0) return state;
  if (move.type === 'step') {
    const count = rows[state.row]?.items.length ?? 0;
    const col = stepSwitcherIndex(state.col, move.delta, count);
    return { ...state, col, wantCol: col };
  }
  if (move.type === 'advance') {
    let { row, col } = state;
    for (let left = Math.abs(move.delta); left > 0; left--) {
      ({ row, col } = advanceOne(rows, row, col, move.delta > 0 ? 1 : -1));
    }
    return { ...state, row, col, wantCol: col };
  }
  // With one row there is nowhere to go: keep the column.
  if (rows.length < 2) return state;
  // A row whose tabs were all closed from the switcher is not drawn: pass over it.
  let row = state.row;
  for (let i = 0; i < rows.length; i++) {
    row = stepSwitcherIndex(row, move.delta, rows.length);
    if ((rows[row]?.items.length ?? 0) > 0) break;
  }
  const target = rows[row];
  if (!target || row === state.row) return state;
  // Straight up or down from the selected card; past the end of a shorter row, its last card.
  return { ...state, row, col: Math.min(state.wantCol, Math.max(0, target.items.length - 1)) };
}

/**
 * One card on in reading order: along the row, and past its end into the first card of the next
 * row with tabs (the last card of the previous one going back), from the last row round to the
 * first.
 */
function advanceOne(
  rows: TabSwitcherRow[],
  row: number,
  col: number,
  dir: 1 | -1,
): { row: number; col: number } {
  const count = rows[row]?.items.length ?? 0;
  const along = col + dir;
  if (along >= 0 && along < count) return { row, col: along };
  for (let i = 1; i <= rows.length; i++) {
    const r = stepSwitcherIndex(row, dir * i, rows.length);
    const n = rows[r]?.items.length ?? 0;
    if (n > 0) return { row: r, col: dir > 0 ? 0 : n - 1 };
  }
  return { row, col };
}

/** The tab the selection is on, once the list has loaded. */
export function selectedSwitcherTab(state: SwitcherState): number | undefined {
  return state.rows?.[state.row]?.items[state.col]?.id;
}

/** Applies one event. Once the switcher has an outcome, later events change nothing. */
export function reduceSwitcher(state: SwitcherState, event: SwitcherEvent): SwitcherState {
  if (state.outcome) return state;
  switch (event.type) {
    case 'loaded': {
      const rows = event.data.rows;
      if (!rows.some((r) => r.items.length > 0)) {
        return { ...state, rows, pendingMoves: [], outcome: { type: 'cancel' } };
      }
      const row = Math.min(Math.max(0, event.data.row), rows.length - 1);
      const count = rows[row]?.items.length ?? 0;
      const col = Math.min(Math.max(0, event.data.col), Math.max(0, count - 1));
      let next: SwitcherState = {
        ...state,
        rows,
        row,
        col,
        wantCol: col,
        activeTabId: event.data.activeTabId,
        accentHex: event.data.accentHex,
        pendingMoves: [],
        pendingPick: null,
        pendingCommit: false,
      };
      for (const move of state.pendingMoves) next = applyMove(next, move);
      const picked =
        state.pendingPick === null
          ? next
          : reduceSwitcher(next, { type: 'pick', index: state.pendingPick });
      // A number past the row picks nothing; a release that came with it still switches.
      if (picked.outcome) return picked;
      if (state.pendingCommit) return { ...next, outcome: settle(next, next.col) };
      return next;
    }
    case 'advance':
    case 'step':
    case 'move':
      if (!state.rows) return { ...state, pendingMoves: [...state.pendingMoves, event] };
      return applyMove(state, event);
    case 'pick': {
      if (!state.rows) return { ...state, pendingPick: event.index };
      const count = state.rows[state.row]?.items.length ?? 0;
      if (event.index < 0 || event.index >= count) return state;
      return { ...state, col: event.index, outcome: settle(state, event.index) };
    }
    case 'pickAt': {
      // A click on a card: the row is part of it, so it cannot race a key that changed rows.
      const target = state.rows?.[event.row]?.items[event.index];
      if (!target) return state;
      return {
        ...state,
        row: event.row,
        col: event.index,
        outcome: { type: 'switch', tabId: target.id },
      };
    }
    case 'closed': {
      if (!state.rows) return state;
      const rows = state.rows.map((r) => ({
        ...r,
        items: r.items.filter((t) => t.id !== event.tabId),
      }));
      let { row, col } = state;
      const count = rows[row]?.items.length ?? 0;
      if (count > 0) {
        // The card that slid into its place, or the new last one.
        col = Math.min(col, count - 1);
      } else {
        // The row emptied: on to the next row with tabs, as the hotkey would go.
        const on = advanceOne(rows, row, -1, 1);
        if ((rows[on.row]?.items.length ?? 0) === 0) {
          return { ...state, rows, outcome: { type: 'cancel' } };
        }
        ({ row, col } = on);
      }
      const activeTabId = state.activeTabId === event.tabId ? undefined : state.activeTabId;
      return { ...state, rows, row, col, wantCol: col, activeTabId };
    }
    case 'commit':
      if (!state.rows) return { ...state, pendingCommit: true };
      return { ...state, outcome: settle(state, state.col) };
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
 * The switcher's grid, in CSS pixels. Every card has one width, so columns line up and up/down
 * land on the card straight above or below. A card is a 16:10 preview over a one-line caption;
 * each row has its name above it.
 */
export const SWITCHER_LAYOUT = {
  gap: 12,
  rowGap: 16,
  rowHead: 24,
  cardPad: 6,
  caption: 30,
  /** Padding left and right of the grid. */
  side: 20,
  cardMin: 150,
  cardMax: 300,
  /** Panel padding above and below the rows, and the hint line. */
  chrome: 64,
} as const;
/** The popup window's title bar, on top of its page. */
const TITLE_BAR = 28;

export function switcherCardHeight(width: number): number {
  const { cardPad, caption } = SWITCHER_LAYOUT;
  return Math.round(cardPad * 2 + (width - cardPad * 2) * 0.625 + caption);
}

/**
 * The card width that lets `cols` cards across and `rows` rows down fit in `room` (the panel's
 * whole size), as large as that allows: never smaller than `cardMin` (the grid then scrolls) or
 * larger than `cardMax`.
 */
export function fitSwitcherCard(
  cols: number,
  rows: number,
  room: { width: number; height: number },
): number {
  const { gap, rowGap, rowHead, cardPad, caption, side, cardMin, cardMax, chrome } =
    SWITCHER_LAYOUT;
  const c = Math.max(1, cols);
  const byWidth = (room.width - side * 2 - (c - 1) * gap) / c;
  const perRow = (room.height - chrome) / Math.max(1, rows) - rowHead - rowGap;
  const byHeight = (perRow - cardPad * 2 - caption) / 0.625 + cardPad * 2;
  return Math.floor(Math.max(cardMin, Math.min(cardMax, byWidth, byHeight)));
}

/** The panel's size for `cols` × `rows` cards of `cardWidth`. */
export function switcherGridSize(
  cols: number,
  rows: number,
  cardWidth: number,
): { width: number; height: number } {
  const { gap, rowGap, rowHead, side, chrome } = SWITCHER_LAYOUT;
  const c = Math.max(1, cols);
  return {
    width: c * cardWidth + (c - 1) * gap + side * 2,
    height: chrome + Math.max(1, rows) * (rowHead + rowGap + switcherCardHeight(cardWidth)),
  };
}

/**
 * Size of the switcher window for the widest row of `cards` cards and `spaceRows` Space rows:
 * the grid at the card size the view will pick in it, so no empty band is left. Never larger than
 * the browser window it opens over (less a margin): a window that does not fit gets its bounds
 * rejected and opens at a default size without focus. Past the smallest card the grid scrolls.
 */
export function switcherWindowSize(
  cards: number,
  spaceRows: number,
  maxSize: { width: number; height: number } = {
    width: Number.POSITIVE_INFINITY,
    height: Number.POSITIVE_INFINITY,
  },
): { width: number; height: number } {
  const cols = Math.max(1, Math.min(cards, HOTKEY_SWITCHER_LIMIT));
  const rows = 1 + Math.max(0, spaceRows);
  const room = { width: maxSize.width - 40, height: maxSize.height - 40 - TITLE_BAR };
  const grid = switcherGridSize(cols, rows, fitSwitcherCard(cols, rows, room));
  return {
    width: Math.round(Math.min(grid.width, maxSize.width - 40)),
    height: Math.round(Math.min(grid.height + TITLE_BAR, maxSize.height - 40)),
  };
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

// Viewport fractions remain valid across the host's inverse zoom transform.
type SwitcherFrameClick = { type: 'frameClick'; x: number; y: number };

/** Service Worker → switcher view. */
export type SwitcherToView =
  | SwitcherFrameClick
  | {
      type: 'render';
      rows: TabSwitcherRow[];
      row: number;
      col: number;
      accentHex?: string;
    };

/**
 * Input the page or the view forwards: a key action, the hotkey modifier going up (`release`),
 * or focus moving elsewhere (`dismiss`: close without pulling focus back).
 */
export type SwitcherInput =
  | SwitcherKeyAction
  | SwitcherFrameClick
  | { type: 'pickAt'; row: number; index: number }
  | { type: 'release' }
  | { type: 'dismiss' };

/** Switcher view → Service Worker. The first message names the session from the view's URL. */
export type SwitcherFromView =
  | { type: 'hello'; session: string }
  | { type: 'input'; input: SwitcherInput };

/** Checks input that crossed a message boundary (from the page or the view). */
export function isSwitcherInput(v: unknown): v is SwitcherInput {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  const fraction = (n: unknown) => typeof n === 'number' && n >= 0 && n < 1;
  const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  switch (o.type) {
    case 'frameClick':
      return fraction(o.x) && fraction(o.y);
    case 'advance':
    case 'step':
    case 'move':
      return o.delta === 1 || o.delta === -1;
    case 'pick':
      return count(o.index);
    case 'pickAt':
      return count(o.row) && count(o.index);
    case 'close':
    case 'commit':
    case 'cancel':
    case 'release':
    case 'dismiss':
      return true;
    default:
      return false;
  }
}
