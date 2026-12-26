import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_STATE } from '../core/derive';
import { DEFAULT_SETTINGS } from '../core/settings';
import type { SidebarState } from '../core/types';
import * as api from './api';
import { type SidebarData, useSidebarData } from './use-sidebar-data';

vi.mock('./api', () => ({
  getCurrentWindowId: vi.fn(),
  loadSettings: vi.fn(),
  loadArchivedTabs: vi.fn(),
  loadSidebarState: vi.fn(),
  sendCommand: vi.fn(),
  subscribeToWindowUpdates: vi.fn(),
}));

function snapshot(title: string): SidebarState {
  return {
    ...EMPTY_STATE,
    tabs: new Map([
      [
        5,
        {
          id: 5,
          title,
          url: 'https://local.invalid/',
          status: 'complete',
          audible: false,
          muted: false,
        },
      ],
    ]),
  };
}
function delaySnapshot() {
  let send!: (value: SidebarState) => void;
  const response = new Promise<SidebarState>((resolve) => {
    send = resolve;
  });
  vi.mocked(api.loadSidebarState).mockImplementationOnce(() => response);
  return send;
}

describe('sidebar window subscriptions', () => {
  let root: Root;
  let current: SidebarData;
  let move: () => void;
  const listeners = new Map<number, api.WindowSubscriptionCallbacks>();
  function View() {
    current = useSidebarData();
    return null;
  }
  const mount = () =>
    act(async () => {
      root.render(<View />);
    });
  const moveTo = (id: number) =>
    act(async () => {
      vi.mocked(api.getCurrentWindowId).mockResolvedValue(id);
      move();
    });
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('chrome', {
      tabs: {
        onAttached: {
          addListener: (cb: () => void) => {
            move = cb;
          },
          removeListener: vi.fn(),
        },
      },
    });
    vi.mocked(api.getCurrentWindowId).mockResolvedValue(1);
    vi.mocked(api.loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(api.loadArchivedTabs).mockResolvedValue([]);
    vi.mocked(api.loadSidebarState).mockResolvedValue(snapshot('current'));
    vi.mocked(api.subscribeToWindowUpdates).mockImplementation((id, callbacks) => {
      listeners.set(id, callbacks);
      return () => {
        listeners.delete(id);
      };
    });
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.resetAllMocks();
    expect(listeners.size).toBe(0);
  });
  it('preserves a live title and icon that arrived during the first read of the destination', async () => {
    await mount();
    const send = delaySnapshot();
    await moveTo(2);
    expect(current.windowId).toBeNull();
    await act(async () => {
      listeners.get(2)?.onTabPatch(5, { title: 'new title' });
      listeners.get(2)?.onTabPatch(5, { favIconUrl: 'https://icon.invalid/' });
      send(snapshot('old title'));
    });
    expect(current.windowId).toBe(2);
    expect(current.state.tabs.get(5)).toMatchObject({
      title: 'new title',
      favIconUrl: 'https://icon.invalid/',
    });
  });
  it('observes a removed tab while a snapshot is still pending', async () => {
    const send = delaySnapshot();
    await mount();
    vi.mocked(api.loadSidebarState).mockResolvedValue(EMPTY_STATE);
    await act(async () => {
      listeners.get(1)?.onReload();
      send(snapshot('removed'));
    });
    expect(current.loaded).toBe(true);
    expect(current.state.tabs.size).toBe(0);
  });
  it('also keeps live title edits during ordinary reloads and ignores a previous window on a round trip', async () => {
    await mount();
    const send = delaySnapshot();
    await act(async () => {
      const done = current.reload();
      listeners.get(1)?.onTabPatch(5, { title: 'changed' });
      send(snapshot('old'));
      await done;
    });
    expect(current.state.tabs.get(5)?.title).toBe('changed');
    const late = delaySnapshot();
    const old = current.reload();
    await moveTo(2);
    await moveTo(1);
    await act(async () => {
      late(snapshot('stale'));
      await old;
    });
    expect(current.windowId).toBe(1);
    expect(current.state.tabs.get(5)?.title).toBe('current');
    expect([...listeners.keys()]).toEqual([1]);
  });
  it('keeps a newer settings and archive event while their first reads are outstanding', async () => {
    let send!: (next: typeof DEFAULT_SETTINGS) => void;
    vi.mocked(api.loadSettings).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          send = resolve;
        }),
    );
    await mount();
    vi.mocked(api.loadSettings).mockResolvedValue({ ...DEFAULT_SETTINGS, overlayWidthPx: 415 });
    const entry = {
      id: 'new',
      url: 'https://new.invalid/',
      title: 'New',
      spaceName: 'Test',
      archivedAt: 1,
    };
    vi.mocked(api.loadArchivedTabs).mockResolvedValue([entry]);
    await act(async () => {
      listeners.get(1)?.onSettingsChange();
      listeners.get(1)?.onArchiveChange();
    });
    await act(async () => {
      send(DEFAULT_SETTINGS);
    });
    expect(current.loaded).toBe(true);
    expect(current.settings.overlayWidthPx).toBe(415);
    expect(current.archivedTabs).toEqual([entry]);
  });
});
