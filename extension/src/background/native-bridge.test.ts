import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from './engine';
import { startNativeBridge } from './native-bridge';
import { STORAGE_KEYS } from '../shared/storage';

interface Node {
  id: string;
  title: string;
  parentId?: string;
  url?: string;
  folderType?: string;
  children?: Node[];
}

/**
 * Brave-like bookmark tree where an ordinary Bookmarks Bar folder got the low ID "2" and the
 * permanent folders do not use Chrome's conventional 1/2/3 IDs.
 */
function braveTree(): Node {
  return {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: 'Bookmarks Bar',
        parentId: '0',
        folderType: 'bookmarks-bar',
        children: [{ id: '2', title: 'Work', parentId: '1', children: [] }],
      },
      {
        id: '7',
        title: 'Other Bookmarks',
        parentId: '0',
        folderType: 'other',
        children: [
          {
            id: '20',
            title: 'Arcline',
            parentId: '7',
            children: [
              { id: '21', title: 'Favorites', parentId: '20', children: [] },
              { id: '22', title: 'Main', parentId: '20', children: [] },
            ],
          },
        ],
      },
      { id: '8', title: 'Mobile Bookmarks', parentId: '0', folderType: 'mobile', children: [] },
    ],
  };
}

function installChrome(tree: Node) {
  const find = (id: string, cur: Node = tree): Node | undefined => {
    if (cur.id === id) return cur;
    for (const c of cur.children ?? []) {
      const hit = find(id, c);
      if (hit) return hit;
    }
    return undefined;
  };
  const strip = (n: Node): Node => ({ ...n, children: undefined });
  const local: Record<string, unknown> = {
    [STORAGE_KEYS.root]: { rootId: '20', favoritesId: '21' },
  };
  let onMessage: ((msg: unknown) => void) | undefined;
  const postMessage = vi.fn();

  const chromeMock = {
    runtime: {
      lastError: undefined,
      connectNative: () => ({
        onMessage: { addListener: (fn: (msg: unknown) => void) => (onMessage = fn) },
        onDisconnect: { addListener: () => undefined },
        postMessage,
      }),
    },
    storage: {
      local: {
        get: async (key: string) => ({ [key]: local[key] }),
        set: async (items: Record<string, unknown>) => Object.assign(local, items),
      },
    },
    bookmarks: {
      getTree: async () => [tree],
      getSubTree: async (id: string) => {
        const n = find(id);
        return n ? [n] : [];
      },
      get: async (ids: string | string[]) => {
        const list = (Array.isArray(ids) ? ids : [ids]).map((id) => find(id));
        if (list.some((n) => !n)) throw new Error("Can't find bookmark for id.");
        return list.map((n) => strip(n as Node));
      },
      getChildren: async (id: string) => (find(id)?.children ?? []).map(strip),
      create: async (details: { parentId?: string; title?: string; url?: string }) => ({
        id: '999',
        parentId: details.parentId,
        title: details.title ?? '',
        url: details.url,
      }),
    },
    tabs: {
      query: async (q?: { active?: boolean }) => {
        const all = [
          {
            id: 10,
            windowId: 1,
            title: 'GitHub',
            url: 'https://github.com/',
            active: false,
            lastAccessed: 100,
          },
          {
            id: 11,
            windowId: 1,
            title: 'Arcline Docs',
            url: 'https://arcline.dev/',
            active: true,
            lastAccessed: 200,
          },
          {
            id: 12,
            windowId: 1,
            title: 'Extensions',
            url: 'chrome://extensions',
            active: false,
            lastAccessed: 300,
          },
        ];
        return q?.active ? all.filter((t) => t.active) : all;
      },
      get: async (id: number) => ({ id, windowId: 1, url: 'https://github.com/' }),
      update: vi.fn(async () => undefined),
    },
    windows: {
      getLastFocused: async () => ({ id: 1, type: 'normal' }),
      getAll: async () => [{ id: 1, type: 'normal' }],
      update: vi.fn(async () => undefined),
    },
  };
  Object.defineProperty(globalThis, 'chrome', { value: chromeMock, configurable: true });

  return {
    async call(method: string, params: Record<string, unknown>) {
      if (!onMessage) throw new Error('bridge not connected');
      postMessage.mockClear();
      onMessage({ id: 'req-1', method, params });
      await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());
      return postMessage.mock.calls[0]?.[0] as {
        ok: boolean;
        data?: Record<string, unknown>;
        error?: { message: string };
      };
    },
  };
}

describe('native bridge protected root folders', () => {
  let bridge: ReturnType<typeof installChrome>;

  beforeEach(() => {
    bridge = installChrome(braveTree());
    startNativeBridge({ run: vi.fn(async () => undefined) } as unknown as Engine);
  });

  it('allows deleting an ordinary folder even when Brave gave it a low ID like "2"', async () => {
    const res = await bridge.call('bookmarks.delete', { id: '2', dryRun: true });
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({ dryRun: true, id: '2', title: 'Work', wouldSucceed: true });
  });

  it.each([
    ['0', 'tree root'],
    ['1', 'Bookmarks Bar'],
    ['7', 'Other Bookmarks'],
    ['8', 'Mobile Bookmarks'],
    ['20', 'Arcline root'],
    ['21', 'Favorites'],
  ])('refuses to delete protected folder %s (%s) resolved from the live tree', async (id) => {
    const res = await bridge.call('bookmarks.delete', { id, dryRun: true });
    expect(res.ok).toBe(false);
    expect(res.error?.message).toMatch(/Cannot delete protected root folder/);
  });

  it('lists open http(s) tabs sorted with active first and focuses a tab', async () => {
    const listRes = await bridge.call('tabs.list', {});
    expect(listRes.ok).toBe(true);
    const tabs = (listRes.data as { tabs: Array<{ id: number }> }).tabs;
    expect(tabs.map((t) => t.id)).toEqual([11, 10]);

    const focusRes = await bridge.call('tabs.focus', { tabId: 10 });
    expect(focusRes.ok).toBe(true);
    expect(focusRes.data).toMatchObject({ focused: true, tabId: 10 });
  });

  it('switches Space and pins the active tab via bridge', async () => {
    const switchRes = await bridge.call('space.switch', { space: 'Main' });
    expect(switchRes.ok).toBe(true);
    expect(switchRes.data).toMatchObject({ switched: true, id: '22', name: 'Main' });

    const pinRes = await bridge.call('tabs.pinActive', { space: 'Main' });
    expect(pinRes.ok).toBe(true);
    expect(pinRes.data).toMatchObject({
      title: 'Arcline Docs',
      url: 'https://arcline.dev/',
      space: 'Main',
    });
  });
});
