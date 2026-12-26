import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openPopupResult } from './use-command-bar-host';
import { useOpenTabs } from './use-open-tabs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function event() {
  const listeners = new Set<() => void>();
  return {
    addListener: (cb: () => void) => listeners.add(cb),
    removeListener: (cb: () => void) => listeners.delete(cb),
    emit: () => {
      for (const cb of listeners) cb();
    },
  };
}
const tabs = [
  { id: 10, windowId: 1, incognito: false, url: 'https://first.invalid/' },
  { id: 11, windowId: 2, incognito: false, url: 'https://second.invalid/' },
  {
    id: 12,
    windowId: 3,
    incognito: true,
    url: 'https://private.invalid/',
    title: 'Private',
    favIconUrl: 'https://icon.invalid/',
  },
  { id: 13, windowId: 4, url: 'https://unknown.invalid/' },
];

describe('live Command Bar tab suggestions', () => {
  let root: Root;
  let output: ReturnType<typeof useOpenTabs>;
  let query: ReturnType<typeof vi.fn<() => Promise<typeof tabs>>>;
  let current: { incognito?: boolean };
  let attached: ReturnType<typeof event>;
  let removed: ReturnType<typeof event>;
  function View() {
    output = useOpenTabs();
    return null;
  }
  const render = () =>
    act(async () => {
      root.render(<View />);
    });
  beforeEach(() => {
    vi.useFakeTimers();
    current = { incognito: false };
    query = vi.fn(async () => tabs);
    attached = event();
    removed = event();
    vi.stubGlobal('chrome', {
      windows: { getCurrent: async () => current },
      tabs: {
        query,
        onCreated: event(),
        onRemoved: removed,
        onActivated: event(),
        onUpdated: event(),
        onAttached: attached,
        onDetached: event(),
      },
    });
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it.each([
    [false, [10, 11]],
    [true, [12]],
    [undefined, []],
  ] as const)(
    'only shows same-mode tabs when the host reports incognito=%s',
    async (incognito, expected) => {
      current = { incognito };
      await render();
      expect(output.loaded).toBe(true);
      expect(output.tabs.map((t) => t.id)).toEqual(expected);
    },
  );

  it('becomes usable during a continuous burst without taking older snapshots over newer ones', async () => {
    let finish!: (value: typeof tabs) => void;
    query.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await render();
    query.mockResolvedValue(tabs.slice(1));
    await act(async () => {
      for (let i = 0; i < 15; i++) {
        attached.emit();
        await vi.advanceTimersByTimeAsync(20);
      }
      finish(tabs);
    });
    expect(output.loaded).toBe(true);
    expect(output.tabs.map((tab) => tab.id)).toEqual([11]);
    expect(query.mock.calls.length).toBeLessThanOrEqual(9);
  });

  it('rejects an old result after the tab moved and was then removed', async () => {
    await render();
    let finish!: (value: typeof tabs) => void;
    query.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => {
      attached.emit();
      await vi.advanceTimersByTimeAsync(45);
    });
    expect(query).toHaveBeenCalledTimes(2);
    query.mockResolvedValue([]);
    await act(async () => {
      removed.emit();
      await vi.advanceTimersByTimeAsync(45);
      finish(tabs);
    });
    expect(output.tabs).toEqual([]);
  });
});

describe('popup navigation', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each([true, false])(
    'only opens search results in the popup browsing mode (incognito=%s)',
    async (incognito) => {
      const url = 'https://result.invalid/';
      const createTab = vi.fn();
      const createWindow = vi.fn();
      const update = vi.fn(async () => undefined);
      const wins = [
        { id: 10, incognito: !incognito },
        { id: 20, incognito },
      ];
      vi.stubGlobal('chrome', {
        tabs: { create: createTab },
        windows: {
          getCurrent: async () => ({ incognito }),
          getAll: async () => wins,
          create: createWindow,
          update,
        },
      });
      await openPopupResult(url);
      expect(createTab).toHaveBeenCalledExactlyOnceWith({ windowId: 20, url, active: true });
      expect(update).toHaveBeenCalledExactlyOnceWith(20, { focused: true });
      expect(createWindow).not.toHaveBeenCalled();
      wins.pop();
      await openPopupResult(url);
      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createWindow).toHaveBeenCalledExactlyOnceWith({
        type: 'normal',
        incognito,
        url,
        focused: true,
      });
    },
  );
});
