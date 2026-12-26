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
      id: 'test-extension',
      getManifest: () => ({ version: 'test' }),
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
      update: vi.fn(),
      move: vi.fn(),
      removeTree: vi.fn(),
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
            incognito: false,
            title: 'GitHub',
            url: 'https://github.com/',
            active: false,
            lastAccessed: 100,
          },
          {
            id: 11,
            windowId: 1,
            incognito: false,
            title: 'Arcline Docs',
            url: 'https://arcline.dev/',
            active: true,
            lastAccessed: 200,
          },
          {
            id: 12,
            windowId: 1,
            incognito: false,
            title: 'Extensions',
            url: 'chrome://extensions',
            active: false,
            lastAccessed: 300,
          },
        ];
        return q?.active ? all.filter((t) => t.active) : all;
      },
      get: async (id: number) => ({
        id,
        windowId: 1,
        incognito: false,
        url: 'https://github.com/',
      }),
      update: vi.fn(async () => undefined),
    },
    windows: {
      getLastFocused: async () => ({ id: 1, type: 'normal', incognito: false }),
      getAll: async () => [{ id: 1, type: 'normal', incognito: false }],
      update: vi.fn(async () => undefined),
    },
  };
  Object.defineProperty(globalThis, 'chrome', { value: chromeMock, configurable: true });

  return {
    bookmarks: chromeMock.bookmarks,
    tabs: chromeMock.tabs,
    windows: chromeMock.windows,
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

  const privateTab = {
    id: 777,
    windowId: 7,
    title: 'Private fixture',
    url: 'https://private.invalid/',
    lastAccessed: 500,
    active: true,
    incognito: true,
  };

  it('never lists private titles or URLs via the native bridge', async () => {
    const regular = await bridge.tabs.query();
    bridge.tabs.query = async () => [privateTab, ...regular];
    const result = await bridge.call('tabs.list', {});
    expect(result.ok).toBe(true);
    expect((result.data as { tabs: { id: number }[] }).tabs.map((t) => t.id)).toEqual([11, 10]);
    expect(JSON.stringify(result)).not.toContain(privateTab.url);
  });

  it('rejects direct private tab IDs before focusing or returning a URL', async () => {
    bridge.tabs.get = async () => privateTab;
    const result = await bridge.call('tabs.focus', { tabId: privateTab.id });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(privateTab.url);
    expect(bridge.tabs.update).not.toHaveBeenCalled();
    expect(bridge.windows.update).not.toHaveBeenCalled();
  });

  it('cannot bookmark a private selection even if tab and window snapshots differ', async () => {
    bridge.tabs.query = async () => [privateTab];
    const create = vi.spyOn(bridge.bookmarks, 'create');
    const result = await bridge.call('tabs.pinActive', { space: 'Main' });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(privateTab.url);
    expect(create).not.toHaveBeenCalled();
  });

  it('never applies a private-window command to a different visible window', async () => {
    bridge.windows.getLastFocused = async () => ({ id: 7, type: 'normal', incognito: true });
    expect((await bridge.call('space.switch', { space: 'Main' })).ok).toBe(false);
    expect(bridge.windows.update).not.toHaveBeenCalled();
  });

  it('skips private windows when resolving a fallback', async () => {
    bridge.windows.getLastFocused = async () => {
      throw new Error('no current window');
    };
    bridge.windows.getAll = async () => [
      { id: 7, type: 'normal', incognito: true },
      { id: 2, type: 'normal', incognito: false },
    ];
    const result = await bridge.call('space.switch', { space: 'Main' });
    expect(result.ok).toBe(true);
    expect(result.data?.windowId).toBe(2);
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

describe('native bridge request and response contracts', () => {
  const url = 'https://example.org/';
  const run = vi.fn(async (_cmd: unknown) => '123');
  let bridge: ReturnType<typeof installChrome>;

  beforeEach(() => {
    const tree = braveTree();
    const main = tree.children?.[1]?.children?.[0]?.children?.[1];
    if (!main) throw new Error('missing Main fixture');
    main.children = [
      {
        id: '23',
        title: 'Docs',
        parentId: '22',
        children: [{ id: '24', title: 'Page', parentId: '23', url }],
      },
    ];
    run.mockClear();
    bridge = installChrome(tree);
    startNativeBridge({ run } as unknown as Engine);
  });

  async function request(method: string, params: Record<string, unknown> = {}) {
    const res = await bridge.call(method, params);
    expect(res, method).toMatchObject({ ok: true });
    return res.data;
  }

  it('reports identity, tree structure, paths and recursive counts without mutations', async () => {
    expect(await request('ping')).toEqual({
      extensionId: 'test-extension',
      version: 'test',
      spacesCount: 1,
    });
    const space = { id: '22', name: 'Main', pins: 1, folders: 1 };
    expect(await request('spaces.list')).toMatchObject({ spaces: [space], favorites: [] });
    expect(await request('space.tree', { space: '22' })).toEqual({
      space,
      nodes: [
        {
          id: '23',
          kind: 'folder',
          title: 'Docs',
          children: [{ id: '24', kind: 'pin', title: 'Page', url }],
        },
      ],
    });
    expect(await request('bookmarks.tree', { root: 'BAR' })).toMatchObject({
      roots: [{ key: 'bar', id: '1', folders: 1 }],
    });
    expect(await request('space.delete', { space: 'Main', dryRun: true })).toEqual({
      ...space,
      dryRun: true,
      path: ['Other Bookmarks', 'Arcline', 'Main'],
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('resolves Space IDs, preserves empty icons and forwards the window only where needed', async () => {
    expect(await request('space.create', { name: ' Next ', hue: 0, icon: ' x ' })).toEqual({
      id: '123',
      name: 'Next',
    });
    expect(await request('space.rename', { space: '22', name: ' New ' })).toEqual({
      id: '22',
      previousName: 'Main',
      name: 'New',
    });
    expect(await request('space.theme', { space: 'Main', hue: 90, icon: '' })).toEqual({
      id: '22',
      name: 'Main',
      hue: 90,
      icon: '',
    });
    expect(await request('space.delete', { space: 'Main' })).toEqual({
      id: '22',
      name: 'Main',
      deleted: true,
      pins: 1,
      folders: 1,
    });
    expect(run.mock.calls.map(([cmd]) => cmd)).toEqual([
      { type: 'createSpace', windowId: 1, name: 'Next', hue: 0, icon: 'x' },
      { type: 'updateSpace', spaceId: '22', name: 'New' },
      { type: 'updateSpace', spaceId: '22', hue: 90, icon: '' },
      { type: 'deleteSpace', windowId: 1, spaceId: '22' },
    ]);
  });

  it('distinguishes browser moves from moves that also reassign tabs', async () => {
    const destination = { space: 'Main', folder: 'Docs' };
    expect(await request('pin.add', { ...destination, url })).toEqual({
      ...destination,
      id: '999',
      title: url,
      url,
    });
    expect(await request('pin.rename', { id: '24', title: ' New ' })).toEqual({
      id: '24',
      title: 'New',
    });
    expect(run).toHaveBeenCalledWith({ type: 'renameBookmark', id: '24', title: 'New' });
    expect(await request('pin.move', { ...destination, id: '24', index: 0 })).toEqual({
      ...destination,
      id: '24',
      parentId: '23',
    });
    expect(run).toHaveBeenCalledWith({
      type: 'moveNode',
      windowId: 1,
      id: '24',
      parentId: '23',
      index: 0,
    });
    expect(await request('bookmarks.move', { ...destination, id: '2', index: -1 })).toEqual({
      ...destination,
      id: '2',
      title: 'Work',
      kind: 'folder',
      moved: true,
      parentId: '23',
    });
    expect(bridge.bookmarks.move).toHaveBeenCalledExactlyOnceWith('2', { parentId: '23' });
    expect(
      (await bridge.call('bookmarks.move', { ...destination, id: '7' })).error?.message,
    ).toContain('protected root');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('validates folder identity, parent path, protected roots and recursive removal', async () => {
    expect(await request('folder.create', { space: '22', title: ' New ', parent: 'Docs' })).toEqual(
      { id: '999', title: 'New', parent: 'Docs', space: 'Main' },
    );
    expect(await request('folder.rename', { id: '23', title: ' Old ' })).toEqual({
      id: '23',
      previousTitle: 'Docs',
      title: 'Old',
    });
    expect(bridge.bookmarks.update).toHaveBeenCalledExactlyOnceWith('23', { title: 'Old' });
    expect((await bridge.call('folder.rename', { id: '20', title: 'x' })).error?.message).toContain(
      'protected root',
    );
    expect((await bridge.call('folder.delete', { id: '24' })).error?.message).toContain('pin');
    expect(await request('folder.delete', { id: '23', dryRun: true })).toMatchObject({
      requiresRecursive: true,
      wouldSucceed: false,
      pins: 1,
    });
    expect((await bridge.call('folder.delete', { id: '23' })).error?.message).toContain(
      '--recursive',
    );
    expect(await request('pin.delete', { id: '24', dryRun: true })).toMatchObject({
      kind: 'pin',
      wouldSucceed: true,
      inArclineRoot: true,
    });
    expect(run).not.toHaveBeenCalled();
    expect(bridge.bookmarks.removeTree).not.toHaveBeenCalled();
    // The engine stub leaves the node in place. The bridge must detect that.
    expect((await bridge.call('pin.delete', { id: '24' })).error?.message).toContain(
      'still exists',
    );
    expect(run).toHaveBeenCalledWith({ type: 'deleteBookmark', id: '24', windowId: 1 });
    expect((await bridge.call('bookmarks.delete', { id: '2' })).error?.message).toContain(
      'still exists',
    );
    expect(bridge.bookmarks.removeTree).toHaveBeenCalledExactlyOnceWith('2');
  });

  it('rejects unsafe URLs and delegates favorite mutations', async () => {
    for (const method of ['pin.add', 'favorite.add']) {
      expect(
        (await bridge.call(method, { space: '22', url: 'javascript:alert(1)' })).error?.message,
      ).toContain('safe');
    }
    expect(await request('favorite.add', { url })).toEqual({ id: '123', title: url, url });
    expect(await request('favorite.delete', { id: '123' })).toEqual({ id: '123', deleted: true });
    expect(run.mock.calls.map(([cmd]) => cmd)).toEqual([
      { type: 'addUrlFavorite', url, title: url },
      { type: 'removeFavorite', windowId: 1, favoriteId: '123' },
    ]);
  });

  it('keeps a custom search identity across prefix edits and clears disabled IDs on delete', async () => {
    const id = 'custom:docs';
    const urlTemplate = 'https://example.org/?q=%s';
    expect(
      await request('siteSearch.add', { prefix: ' Docs ', label: 'Find', url: urlTemplate }),
    ).toMatchObject({ prefix: 'docs', id, urlTemplate });
    expect(await request('siteSearch.edit', { prefix: 'docs', newPrefix: 'ref' })).toMatchObject({
      prefix: 'ref',
      id,
      label: 'Find',
    });
    expect(await request('siteSearch.setEnabled', { prefix: 'REF', enabled: false })).toEqual({
      id,
      enabled: false,
    });
    expect(await request('siteSearch.list')).toMatchObject({
      custom: [{ id, enabled: false }],
      disabledSiteSearchIds: [id],
    });
    expect(await request('siteSearch.delete', { id })).toEqual({
      deleted: true,
      id,
      prefix: 'ref',
    });
    expect(await request('siteSearch.list')).toMatchObject({
      custom: [],
      disabledSiteSearchIds: [],
    });
    expect((await bridge.call('unknown', {})).error?.message).toEqual(
      'Unknown bridge method: unknown',
    );
  });
});
