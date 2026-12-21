import { describe, expect, it } from 'vitest';
import {
  buildSwitcherRows,
  centerOver,
  defaultSwitcherKeys,
  formatSwitcherKey,
  resolveSwitcherKeys,
  sanitizeSwitcherKeys,
  switcherKeyToken,
  type TabSwitcherRow,
  mergeMru,
  orderTabsByMru,
  recordMruTab,
  removeMruTab,
  seedMruFromTabs,
  stepSwitcherIndex,
  switcherKeyDown,
  reduceSwitcher,
  selectedSwitcherTab,
  type SwitcherEvent,
  type SwitcherState,
  initialSwitcherState,
  switcherModifiersReleased,
  switcherWindowSize,
  fitSwitcherCard,
  switcherGridSize,
  SWITCHER_LAYOUT,
} from '../tab-switcher';

describe('tab-switcher MRU ordering & selection', () => {
  it('moves activated tab to front without duplicates and removes closed tabs', () => {
    let mru: number[] = [];
    mru = recordMruTab(mru, 1);
    mru = recordMruTab(mru, 2);
    mru = recordMruTab(mru, 3);
    mru = recordMruTab(mru, 1);
    expect(mru).toEqual([1, 3, 2]);
    expect(removeMruTab(mru, 3)).toEqual([1, 2]);
  });

  it('orders open tabs by MRU and appends unseen tabs up to limit', () => {
    const tabs = [
      { id: 10, title: 'A' },
      { id: 20, title: 'B' },
      { id: 30, title: 'C' },
      { id: 40, title: 'D' },
    ];
    const ordered = orderTabsByMru(tabs, [30, 10, 999], 3);
    expect(ordered.map((t) => t.id)).toEqual([30, 10, 20]);
  });

  it('wraps selection index forward and backward cleanly', () => {
    expect(stepSwitcherIndex(0, 1, 5)).toBe(1);
    expect(stepSwitcherIndex(4, 1, 5)).toBe(0);
    expect(stepSwitcherIndex(0, -1, 5)).toBe(4);
    expect(stepSwitcherIndex(0, 1, 0)).toBe(0);
  });

  it('rebuilds per-window MRU from lastAccessed after a Service Worker cold start', () => {
    const seeded = seedMruFromTabs([
      { id: 1, windowId: 7, active: false, lastAccessed: 100 },
      { id: 2, windowId: 7, active: true, lastAccessed: 50 },
      { id: 3, windowId: 7, active: false, lastAccessed: 300 },
      { id: 4, windowId: 8, active: true, lastAccessed: 10 },
      { id: 5, windowId: 7, active: false },
      { windowId: 7, active: false, lastAccessed: 999 },
    ]);
    expect(seeded.get(7)).toEqual([2, 3, 1, 5]);
    expect(seeded.get(8)).toEqual([4]);
  });

  it('keeps live activations ahead of the seeded order without duplicates', () => {
    expect(mergeMru([9, 3], [2, 3, 1])).toEqual([9, 3, 2, 1]);
    expect(mergeMru([], [2, 3, 1], 2)).toEqual([2, 3]);
  });
});

describe('hotkey switcher keys', () => {
  const key = (over: Partial<import('../tab-switcher').SwitcherKeyEvent>) => ({
    key: '',
    code: '',
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...over,
  });
  const mac = defaultSwitcherKeys(true);
  const other = defaultSwitcherKeys(false);
  const ctrl = (code: string, shiftKey = false) =>
    switcherKeyDown(
      key({ key: code.replace(/^Key/, '').toLowerCase(), code, ctrlKey: true, shiftKey }),
      mac,
    );

  it('goes on with Q and back with A or ⇧Q, around the row with F and B, down N, up P on a Mac', () => {
    expect(ctrl('KeyQ')).toEqual({ type: 'advance', delta: 1 });
    expect(ctrl('KeyA')).toEqual({ type: 'advance', delta: -1 });
    expect(ctrl('KeyQ', true)).toEqual({ type: 'advance', delta: -1 });
    expect(ctrl('KeyF')).toEqual({ type: 'step', delta: 1 });
    expect(ctrl('KeyB')).toEqual({ type: 'step', delta: -1 });
    expect(ctrl('KeyE')).toBeNull();
    expect(ctrl('KeyN')).toEqual({ type: 'move', delta: 1 });
    expect(ctrl('KeyP')).toEqual({ type: 'move', delta: -1 });
  });

  it('goes on with Tab and around the row with the arrows everywhere, with no letter outside a Mac', () => {
    for (const bindings of [mac, other]) {
      expect(switcherKeyDown(key({ key: 'ArrowRight', code: 'ArrowRight' }), bindings)).toEqual({
        type: 'step',
        delta: 1,
      });
      expect(switcherKeyDown(key({ key: 'ArrowUp', code: 'ArrowUp' }), bindings)).toEqual({
        type: 'move',
        delta: -1,
      });
      expect(switcherKeyDown(key({ key: 'Tab', code: 'Tab', ctrlKey: true }), bindings)).toEqual({
        type: 'advance',
        delta: 1,
      });
      expect(
        switcherKeyDown(key({ key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true }), bindings),
      ).toEqual({ type: 'advance', delta: -1 });
    }
    expect(switcherKeyDown(key({ key: 'n', code: 'KeyN', ctrlKey: true }), other)).toBeNull();
  });

  it('matches the physical key, so Option or another layout cannot change it', () => {
    // ⌥F types ƒ on a US Mac layout; the key is still KeyF.
    expect(switcherKeyDown(key({ key: 'ƒ', code: 'KeyF', altKey: true }), mac)).toEqual({
      type: 'step',
      delta: 1,
    });
  });

  it('follows the user’s own bindings and ignores keys they did not bind', () => {
    const vim = {
      next: [],
      prev: [],
      right: ['KeyL'],
      left: ['KeyH'],
      down: ['KeyJ'],
      up: ['KeyK'],
    };
    expect(switcherKeyDown(key({ key: 'j', code: 'KeyJ', ctrlKey: true }), vim)).toEqual({
      type: 'move',
      delta: 1,
    });
    expect(switcherKeyDown(key({ key: 'f', code: 'KeyF', ctrlKey: true }), vim)).toBeNull();
    // Shift is part of the key: ⇧L is not L.
    expect(switcherKeyDown(key({ key: 'L', code: 'KeyL', shiftKey: true }), vim)).toBeNull();
  });

  it('picks by digit code even when Shift changes the character', () => {
    expect(switcherKeyDown(key({ key: '"', code: 'Digit2', shiftKey: true }), mac)).toEqual({
      type: 'pick',
      index: 1,
    });
    expect(switcherKeyDown(key({ key: '9', code: 'Numpad9' }), mac)).toEqual({
      type: 'pick',
      index: 8,
    });
    expect(switcherKeyDown(key({ key: '0', code: 'Digit0' }), mac)).toBeNull();
  });

  it('closes the selected tab with ⌫ or Delete', () => {
    for (const code of ['Backspace', 'Delete']) {
      expect(switcherKeyDown(key({ key: code, code, ctrlKey: true }), mac)).toEqual({
        type: 'close',
      });
      // Held down: one tab, not every card that slides into its place.
      expect(
        switcherKeyDown(key({ key: code, code, ctrlKey: true, repeat: true }), mac),
      ).toBeNull();
    }
  });

  it('commits on Enter and Space, cancels on Escape, ignores a bare modifier', () => {
    expect(switcherKeyDown(key({ key: 'Enter', code: 'Enter' }), mac)).toEqual({ type: 'commit' });
    expect(switcherKeyDown(key({ key: ' ', code: 'Space' }), mac)).toEqual({ type: 'commit' });
    expect(switcherKeyDown(key({ key: 'Escape', code: 'Escape' }), mac)).toEqual({
      type: 'cancel',
    });
    expect(
      switcherKeyDown(key({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), mac),
    ).toBeNull();
  });

  it('commits only when the last hotkey modifier goes up', () => {
    expect(switcherModifiersReleased(key({ key: 'Control' }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Control', shiftKey: true }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Control', altKey: true }))).toBe(false);
    expect(switcherModifiersReleased(key({ key: 'Alt' }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Shift' }))).toBe(false);
  });

  it('records a key as its code with Shift, and nothing for a bare modifier', () => {
    expect(switcherKeyToken({ key: 'Q', code: 'KeyQ', shiftKey: true })).toBe('Shift+KeyQ');
    expect(switcherKeyToken({ key: 'Control', code: 'ControlLeft', shiftKey: false })).toBeNull();
  });

  it('labels keys for people', () => {
    expect(formatSwitcherKey('Shift+KeyQ', true)).toBe('⇧Q');
    expect(formatSwitcherKey('Shift+KeyQ', false)).toBe('Shift+Q');
    expect(formatSwitcherKey('ArrowLeft', true)).toBe('←');
  });

  it('keeps only bindable keys, each in one direction, and fills missing directions', () => {
    const clean = sanitizeSwitcherKeys(
      {
        right: ['KeyQ', 'Enter', 'Digit1', 'Space', 'Escape', 'nonsense', 42],
        left: ['KeyQ', 'Shift+KeyQ'],
        up: ['KeyP'],
      },
      true,
    );
    expect(clean).toEqual({
      // Not stored: the defaults for this platform. Next and back come first and keep their keys.
      next: ['KeyQ', 'Tab'],
      prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
      right: [],
      left: [],
      down: ['KeyN', 'ArrowDown'],
      up: ['KeyP'],
    });
    expect(sanitizeSwitcherKeys(undefined, true)).toBeNull();
    expect(sanitizeSwitcherKeys(['KeyQ'], true)).toBeNull();
  });

  it('hands the hotkey letter and Tab of a save from before next and back to them', () => {
    const old = {
      right: ['KeyQ', 'KeyL', 'ArrowRight', 'Tab'],
      left: ['KeyA', 'Shift+KeyQ', 'KeyH', 'ArrowLeft', 'Shift+Tab'],
      down: ['KeyJ', 'ArrowDown'],
      up: ['KeyK', 'ArrowUp'],
    };
    expect(sanitizeSwitcherKeys(old, true)).toEqual({
      next: ['KeyQ', 'Tab'],
      prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
      right: ['KeyL', 'ArrowRight'],
      left: ['KeyH', 'ArrowLeft'],
      down: ['KeyJ', 'ArrowDown'],
      up: ['KeyK', 'ArrowUp'],
    });
  });

  it('keeps an empty direction the user cleared', () => {
    expect(
      sanitizeSwitcherKeys({ next: [], prev: [], right: [], left: [], up: [], down: [] }, true),
    ).toEqual({
      next: [],
      prev: [],
      right: [],
      left: [],
      up: [],
      down: [],
    });
  });

  it('uses the platform defaults until the user binds their own', () => {
    expect(resolveSwitcherKeys(null, true)).toEqual(mac);
    expect(resolveSwitcherKeys(null, false)).toEqual(other);
  });
});

describe('hotkey switcher state', () => {
  const tab = (id: number) => ({ id, title: `t${id}`, url: `https://t${id}.test/` });
  // The window: tab 10 in front; Space "Work" has 10, 12, 13; Space "Play" has 11, 14.
  const rows: TabSwitcherRow[] = [
    { kind: 'recent', title: '', items: [10, 11, 12, 13, 14].map(tab) },
    { kind: 'space', title: 'Work', current: true, items: [10, 12, 13].map(tab) },
    { kind: 'space', title: 'Play', items: [11, 14].map(tab) },
  ];
  const loaded = (col = 1, row = 0): SwitcherEvent => ({
    type: 'loaded',
    data: { rows, row, col, activeTabId: 10 },
  });
  const run = (...events: SwitcherEvent[]): SwitcherState =>
    events.reduce(reduceSwitcher, initialSwitcherState());
  const next: SwitcherEvent = { type: 'advance', delta: 1 };
  const back: SwitcherEvent = { type: 'advance', delta: -1 };
  const right: SwitcherEvent = { type: 'step', delta: 1 };
  const left: SwitcherEvent = { type: 'step', delta: -1 };
  const down: SwitcherEvent = { type: 'move', delta: 1 };
  const up: SwitcherEvent = { type: 'move', delta: -1 };
  const commit: SwitcherEvent = { type: 'commit' };

  it('goes on with the hotkey past the end of a row into the next Space, and round to the top', () => {
    // Recent row: 10 11 12 13 14; Work: 10 12 13; Play: 11 14.
    const at = (st: SwitcherState) => [st.row, st.col];
    expect(at(run(loaded(3), next))).toEqual([0, 4]);
    expect(at(run(loaded(4), next))).toEqual([1, 0]);
    expect(at(run(loaded(4), next, next, next, next))).toEqual([2, 0]);
    expect(at(run(loaded(4), next, next, next, next, next, next))).toEqual([0, 0]);
    // Back from the start of a row: the last card of the row above, round to the last row.
    expect(at(run(loaded(0, 1), back))).toEqual([0, 4]);
    expect(at(run(loaded(0), back))).toEqual([2, 1]);
    // Presses made before the list loaded count the same way.
    expect(at(run(next, next, next, loaded(3)))).toEqual([1, 1]);
  });

  it('goes around the same row with right and left', () => {
    expect(run(loaded(4), right).row).toBe(0);
    expect(run(loaded(4), right).col).toBe(0);
    expect(run(loaded(0, 2), left).row).toBe(2);
    expect(run(loaded(0, 2), left).col).toBe(1);
  });

  it('drops a closed tab from every row and keeps the selection in place', () => {
    // Recent row 10 11 12 13 14, on 12; Work 10 12 13.
    const st = run(loaded(2), { type: 'closed', tabId: 12 });
    expect(st.rows?.map((r) => r.items.map((t) => t.id))).toEqual([
      [10, 11, 13, 14],
      [10, 13],
      [11, 14],
    ]);
    expect([st.row, st.col]).toEqual([0, 2]);
    expect(selectedSwitcherTab(st)).toBe(13);
    // The last card of a row: the one before it.
    expect(selectedSwitcherTab(run(loaded(4), { type: 'closed', tabId: 14 }))).toBe(13);
    // A row left empty: on to the next row with tabs; nothing left at all closes the switcher.
    const play = run(loaded(0, 2), { type: 'closed', tabId: 11 }, { type: 'closed', tabId: 14 });
    expect([play.row, play.col]).toEqual([0, 0]);
    expect(play.outcome).toBeNull();
    const one: TabSwitcherRow[] = [{ kind: 'recent', title: '', items: [tab(10)] }];
    const last = [
      { type: 'loaded', data: { rows: one, row: 0, col: 0, activeTabId: 10 } } as SwitcherEvent,
      { type: 'closed', tabId: 10 } as SwitcherEvent,
    ].reduce(reduceSwitcher, initialSwitcherState());
    expect(last.outcome).toEqual({ type: 'cancel' });
  });

  it('passes over a row emptied by closing when moving up or down', () => {
    // Work loses all three tabs from the recent row: down from the recent row lands on Play.
    const st = run(
      loaded(0),
      { type: 'closed', tabId: 10 },
      { type: 'closed', tabId: 12 },
      { type: 'closed', tabId: 13 },
      down,
    );
    expect(st.rows?.[st.row]?.title).toBe('Play');
    expect(selectedSwitcherTab(st)).toBeDefined();
    expect(
      selectedSwitcherTab(
        run(
          loaded(0),
          { type: 'closed', tabId: 10 },
          { type: 'closed', tabId: 12 },
          { type: 'closed', tabId: 13 },
          down,
          up,
        ),
      ),
    ).toBeDefined();
  });

  it('skips a row with no tabs when going on', () => {
    const [recent, work, play] = rows as [TabSwitcherRow, TabSwitcherRow, TabSwitcherRow];
    const withEmpty: TabSwitcherRow[] = [recent, { ...work, items: [] }, play];
    const st = [
      {
        type: 'loaded',
        data: { rows: withEmpty, row: 0, col: 4, activeTabId: 10 },
      } as SwitcherEvent,
      next,
    ].reduce(reduceSwitcher, initialSwitcherState());
    expect([st.row, st.col]).toEqual([2, 0]);
  });

  it('keeps the column a hotkey press lands on for up and down', () => {
    // Into Play's second card by going on, then up: Work's second card.
    const st = run(loaded(4), next, next, next, next, next, up);
    expect([st.row, st.col]).toEqual([1, 1]);
  });

  it('steps along the recent row with each press and switches on release', () => {
    expect(run(loaded(), right, commit).outcome).toEqual({ type: 'switch', tabId: 12 });
  });

  it('switches to the previous tab, in any Space, on a quick tap', () => {
    expect(run(commit, loaded()).outcome).toEqual({ type: 'switch', tabId: 11 });
  });

  it('keeps presses and a release that arrive before the list, in order', () => {
    expect(run(right, right, commit, loaded()).outcome).toEqual({ type: 'switch', tabId: 13 });
    // Down then right: straight down into Work (12, below 11), then one along.
    expect(run(down, right, commit, loaded()).outcome).toEqual({ type: 'switch', tabId: 13 });
  });

  it('moves straight up and down from the selected card', () => {
    const s = run(loaded(), right, down);
    expect([s.row, s.col]).toEqual([1, 2]);
    expect(run(loaded(), down, down, commit).outcome).toEqual({ type: 'switch', tabId: 14 });
    // Even onto the tab in front: the card below is the card below.
    expect(run(loaded(), left, down, commit).outcome).toEqual({ type: 'switch', tabId: 10 });
  });

  it('keeps the column it aims for across a shorter row, like a text cursor', () => {
    // Column 4 (tab 14), down to Work's last (col 2), down to Play's last (col 1), down: back to 4.
    const there = run(loaded(), left, left);
    expect(there.col).toBe(4);
    expect([
      run(loaded(), left, left, down).col,
      run(loaded(), left, left, down, down).col,
    ]).toEqual([2, 1]);
    expect(run(loaded(), left, left, down, down, down)).toMatchObject({ row: 0, col: 4 });
    // A move along the row resets the aim to where it lands.
    expect(run(loaded(), left, left, down, left, up)).toMatchObject({ row: 0, col: 1 });
  });

  it('wraps rows: up from the recent row goes to the last Space', () => {
    const s = run(loaded(), up);
    expect([s.row, s.col]).toEqual([2, 1]);
    expect(run(loaded(), up, down).row).toBe(0);
  });

  it('wraps within a row in both directions', () => {
    // Play's second card (below the selected one), then right past its end: back to the first.
    expect(run(loaded(), down, down, right).col).toBe(0);
    expect(run(loaded(), left, left).col).toBe(4);
  });

  it('ignores presses after the switcher settled', () => {
    const s = run(loaded(), commit, right, down, { type: 'pick', index: 3 });
    expect(s.outcome).toEqual({ type: 'switch', tabId: 11 });
    expect([s.row, s.col]).toEqual([0, 1]);
  });

  it('picks by number in the selected row, ignoring numbers past it', () => {
    expect(run(loaded(), down, down, { type: 'pick', index: 2 }).outcome).toBeNull();
    expect(run(loaded(), down, down, { type: 'pick', index: 1 }).outcome).toEqual({
      type: 'switch',
      tabId: 14,
    });
    expect(run({ type: 'pick', index: 3 }, loaded()).outcome).toEqual({
      type: 'switch',
      tabId: 13,
    });
  });

  it('cancels with nothing to switch to', () => {
    const empty: SwitcherEvent = {
      type: 'loaded',
      data: { rows: [{ kind: 'recent', title: '', items: [] }], row: 0, col: 0 },
    };
    expect(run(empty).outcome).toEqual({ type: 'cancel' });
    expect(run(loaded(), { type: 'cancel' }, commit).outcome).toEqual({ type: 'cancel' });
  });

  it('switches on a release that came before the list, even after a number past the row', () => {
    // 9 pressed, modifier released, then the list: 9 is past the row, the release still counts.
    expect(run({ type: 'pick', index: 8 }, commit, loaded()).outcome).toEqual({
      type: 'switch',
      tabId: 11,
    });
  });

  it('keeps the column when there is no other row to move to', () => {
    const one: SwitcherEvent = {
      type: 'loaded',
      data: { rows: [rows[0] as TabSwitcherRow], row: 0, col: 1, activeTabId: 10 },
    };
    const s = run(one, right, right, down, up);
    expect([s.row, s.col]).toEqual([0, 3]);
  });

  it('picks a card in any row from a click, whatever row is selected', () => {
    expect(run(loaded(), down, { type: 'pickAt', row: 2, index: 1 }).outcome).toEqual({
      type: 'switch',
      tabId: 14,
    });
    expect(run(loaded(), { type: 'pickAt', row: 5, index: 0 }).outcome).toBeNull();
  });
});

describe('hotkey switcher window', () => {
  it('grows with the widest row and the number of Space rows, capped at nine cards', () => {
    const one = switcherWindowSize(3, 0);
    const two = switcherWindowSize(3, 2);
    expect(two.width).toBe(one.width);
    expect(two.height).toBeGreaterThan(one.height);
    expect(switcherWindowSize(20, 0).width).toBe(switcherWindowSize(9, 0).width);
    expect(switcherWindowSize(9, 1, { width: 1200, height: 900 }).width).toBe(1160);
    expect(switcherWindowSize(9, 40, { width: 1200, height: 900 }).height).toBe(860);
  });

  it('is exactly the grid the view draws in it, so no empty band is left', () => {
    for (const [cards, spaces, screen] of [
      [5, 2, { width: 2000, height: 1400 }],
      [8, 3, { width: 1200, height: 1000 }],
      [2, 0, { width: 1512, height: 900 }],
    ] as const) {
      const size = switcherWindowSize(cards, spaces, screen);
      const page = { width: size.width, height: size.height - 28 };
      const card = fitSwitcherCard(cards, spaces + 1, page);
      const grid = switcherGridSize(cards, spaces + 1, card);
      // The grid fills the page; when cards hit their smallest size it may scroll instead.
      if (card > SWITCHER_LAYOUT.cardMin) {
        expect(Math.max(page.width - grid.width, page.height - grid.height)).toBeLessThanOrEqual(2);
      }
      expect(grid.height).toBeGreaterThanOrEqual(page.height - 2);
    }
  });

  it('gives cards the size that fits both across and down, within bounds', () => {
    const { cardMin, cardMax } = SWITCHER_LAYOUT;
    expect(fitSwitcherCard(3, 1, { width: 4000, height: 4000 })).toBe(cardMax);
    expect(fitSwitcherCard(9, 1, { width: 600, height: 4000 })).toBe(cardMin);
    const across = fitSwitcherCard(4, 1, { width: 1000, height: 4000 });
    const down = fitSwitcherCard(4, 4, { width: 1000, height: 800 });
    expect(down).toBeLessThan(across);
    expect(switcherGridSize(4, 4, down).height).toBeLessThanOrEqual(800);
  });

  it('centers horizontally and sits a little above the middle', () => {
    const b = centerOver(
      { left: 100, top: 50, width: 1600, height: 1000 },
      { width: 600, height: 236 },
    );
    expect(b.left).toBe(100 + 500);
    expect(b.top).toBe(Math.round(50 + 764 / 2.6));
  });
});

describe('hotkey switcher rows', () => {
  const t = (id: number, spaceId?: string) => ({
    id,
    title: `t${id}`,
    url: `https://t${id}.test/`,
    ...(spaceId ? { spaceId } : {}),
  });
  const spaces = [
    { id: 'w', title: 'Work', color: '#f00' },
    { id: 'e', title: 'Empty', color: '#0f0' },
    { id: 'p', title: 'Play', color: '#00f' },
  ];

  it('puts every tab by last use first, then one row per Space with tabs, in sidebar order', () => {
    const rows = buildSwitcherRows({
      // Tab strip order; 5 is a Favorite (no Space).
      tabs: [t(1, 'w'), t(2, 'w'), t(3, 'p'), t(4, 'p'), t(5)],
      mruIds: [3, 1, 5, 2],
      spaces,
      currentSpaceId: 'p',
      limit: 9,
    });
    expect(rows.map((r) => [r.kind, r.title, r.items.map((i) => i.id)])).toEqual([
      ['recent', '', [3, 1, 5, 2, 4]],
      ['space', 'Work', [1, 2]],
      ['space', 'Play', [3, 4]],
    ]);
    expect(rows[0]?.items.map((i) => i.spaceColor)).toEqual([
      '#00f',
      '#f00',
      undefined,
      '#f00',
      '#00f',
    ]);
    expect(rows.find((r) => r.current)?.title).toBe('Play');
  });

  it('caps each row at the limit', () => {
    const tabs = Array.from({ length: 12 }, (_, i) => t(i + 1, 'w'));
    const rows = buildSwitcherRows({ tabs, mruIds: [], spaces, limit: 9 });
    expect(rows.map((r) => r.items.length)).toEqual([9, 9]);
  });
});
