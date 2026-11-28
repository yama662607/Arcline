import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from './engine';
import { startNativeBridge } from './native-bridge';
import { STORAGE_KEYS } from './storage';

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
      create: async () => {
        throw new Error('unexpected create');
      },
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
    startNativeBridge({} as Engine);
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
});
