import { describe, expect, it } from 'vitest';
import {
  centerOver,
  mergeMru,
  orderTabsByMru,
  recordMruTab,
  removeMruTab,
  seedMruFromTabs,
  stepSwitcherIndex,
  switcherKeyDown,
  reduceSwitcher,
  type SwitcherEvent,
  type SwitcherState,
  initialSwitcherState,
  switcherModifiersReleased,
  switcherWindowSize,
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

  it('steps forward on Tab and arrows, back with Shift', () => {
    expect(switcherKeyDown(key({ key: 'Tab', code: 'Tab', ctrlKey: true }))).toEqual({
      type: 'step',
      delta: 1,
    });
    expect(
      switcherKeyDown(key({ key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true })),
    ).toEqual({ type: 'step', delta: -1 });
    expect(switcherKeyDown(key({ key: 'ArrowLeft' }))).toEqual({ type: 'step', delta: -1 });
  });

  it('does not treat the letter of some other hotkey as a step', () => {
    expect(switcherKeyDown(key({ key: 'q', code: 'KeyQ', ctrlKey: true }))).toBeNull();
  });

  it('picks by digit code even when Shift changes the character', () => {
    expect(switcherKeyDown(key({ key: '"', code: 'Digit2', shiftKey: true }))).toEqual({
      type: 'pick',
      index: 1,
    });
    expect(switcherKeyDown(key({ key: '9', code: 'Numpad9' }))).toEqual({ type: 'pick', index: 8 });
    expect(switcherKeyDown(key({ key: '0', code: 'Digit0' }))).toBeNull();
  });

  it('commits on Enter, cancels on Escape, ignores other keys', () => {
    expect(switcherKeyDown(key({ key: 'Enter' }))).toEqual({ type: 'commit' });
    expect(switcherKeyDown(key({ key: 'Escape' }))).toEqual({ type: 'cancel' });
    expect(switcherKeyDown(key({ key: 'a', code: 'KeyA' }))).toBeNull();
  });

  it('commits only when the last hotkey modifier goes up', () => {
    expect(switcherModifiersReleased(key({ key: 'Control' }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Control', shiftKey: true }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Control', altKey: true }))).toBe(false);
    expect(switcherModifiersReleased(key({ key: 'Alt' }))).toBe(true);
    expect(switcherModifiersReleased(key({ key: 'Shift' }))).toBe(false);
  });
});

describe('hotkey switcher state', () => {
  const tabs = [10, 11, 12, 13].map((id) => ({
    id,
    title: `t${id}`,
    url: `https://t${id}.test/`,
  }));
  const loaded = (selectedIndex = 1): SwitcherEvent => ({
    type: 'loaded',
    data: { items: tabs, selectedIndex },
  });
  const run = (...events: SwitcherEvent[]): SwitcherState =>
    events.reduce(reduceSwitcher, initialSwitcherState());

  it('steps with each press and switches to the selection on release', () => {
    const s = run(loaded(), { type: 'step', delta: 1 }, { type: 'commit' });
    expect(s.outcome).toEqual({ type: 'switch', tabId: 12 });
  });

  it('keeps presses and a release that arrive before the list', () => {
    const s = run(
      { type: 'step', delta: 1 },
      { type: 'step', delta: 1 },
      { type: 'commit' },
      loaded(),
    );
    expect(s.outcome).toEqual({ type: 'switch', tabId: 13 });
  });

  it('switches to the previous tab on a quick tap', () => {
    expect(run({ type: 'commit' }, loaded()).outcome).toEqual({ type: 'switch', tabId: 11 });
  });

  it('ignores presses after the switcher settled', () => {
    const s = run(
      loaded(),
      { type: 'commit' },
      { type: 'step', delta: 1 },
      { type: 'pick', index: 3 },
    );
    expect(s.outcome).toEqual({ type: 'switch', tabId: 11 });
    expect(s.selectedIndex).toBe(1);
  });

  it('wraps backwards from the first card', () => {
    const s = run(loaded(3), { type: 'step', delta: -1 }, { type: 'step', delta: -1 });
    expect(s.selectedIndex).toBe(1);
  });

  it('keeps a number pressed before the list loaded', () => {
    expect(run({ type: 'pick', index: 3 }, loaded()).outcome).toEqual({
      type: 'switch',
      tabId: 13,
    });
  });

  it('picks by number, ignoring numbers past the list', () => {
    expect(run(loaded(), { type: 'pick', index: 7 }).outcome).toBeNull();
    expect(run(loaded(), { type: 'pick', index: 2 }).outcome).toEqual({
      type: 'switch',
      tabId: 12,
    });
  });

  it('cancels with nothing to switch to', () => {
    const empty: SwitcherEvent = { type: 'loaded', data: { items: [], selectedIndex: 0 } };
    expect(run(empty).outcome).toEqual({ type: 'cancel' });
    expect(run(loaded(), { type: 'cancel' }, { type: 'commit' }).outcome).toEqual({
      type: 'cancel',
    });
  });
});

describe('hotkey switcher window', () => {
  it('sizes to the card count, capped at nine cards', () => {
    expect(switcherWindowSize(3).width).toBe(3 * 162 + 40);
    expect(switcherWindowSize(20).width).toBe(9 * 162 + 40);
    expect(switcherWindowSize(0).width).toBe(162 + 40);
    expect(switcherWindowSize(9, 1200).width).toBe(1160);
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
