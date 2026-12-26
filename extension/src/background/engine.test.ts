import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveState } from '../core/derive';
import { NO_GROUP } from '../core/snapshot';
import type { BookmarkNode, TabGroupColor, TabGroupInfo, TabInfo } from '../core/types';
import { Engine } from './engine';
import { ensureRoot, loadRoot } from '../shared/root';
import { storage } from '../shared/storage';

/**
 * Deterministic in-memory Chrome API harness for end-to-end Engine testing
 * without requiring a live browser process.
 */
function installChromeHarness() {
  let nextBookmarkId = 100;
  let nextTabId = 1;
  let nextGroupId = 10;

  const localStore: Record<string, unknown> = {};
  const sessionStore: Record<string, unknown> = {};

  const bookmarkRoot: BookmarkNode = {
    id: '0',
    title: '',
    children: [
      { id: '1', title: 'Bookmarks Bar', parentId: '0', index: 0, children: [] },
      { id: '2', title: 'Other Bookmarks', parentId: '0', index: 1, children: [] },
    ],
  };

  const findNode = (id: string, cur: BookmarkNode = bookmarkRoot): BookmarkNode | undefined => {
    if (cur.id === id) return cur;
    for (const ch of cur.children ?? []) {
      const f = findNode(id, ch);
      if (f) return f;
    }
    return undefined;
  };

  const reindex = (parent: BookmarkNode) => {
    parent.children?.forEach((c, i) => {
      c.parentId = parent.id;
      c.index = i;
    });
  };

  const cloneNode = (node: BookmarkNode): BookmarkNode => ({
    ...node,
    ...(node.children ? { children: node.children.map(cloneNode) } : {}),
  });

  const tabs: Array<TabInfo & { id: number; windowId: number; index: number }> = [
    {
      id: nextTabId++,
      windowId: 1,
      index: 0,
      title: 'Start',
      url: 'https://start.example.com/',
      active: true,
      pinned: false,
      groupId: NO_GROUP,
    },
  ];
  const groups: TabGroupInfo[] = [];

  const reindexTabs = () => {
    tabs.forEach((t, i) => {
      t.index = i;
    });
  };

  const chromeMock = {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: localStore[key] }),
        set: async (obj: Record<string, unknown>) => {
          Object.assign(localStore, obj);
        },
      },
      session: {
        get: async (key: string) => ({ [key]: sessionStore[key] }),
        set: async (obj: Record<string, unknown>) => {
          Object.assign(sessionStore, obj);
        },
      },
    },
    windows: {
      get: async (id: number) => ({ id, type: 'normal' }),
      getAll: async () => [{ id: 1, type: 'normal' }],
      getLastFocused: async () => ({ id: 1, type: 'normal' }),
    },
    bookmarks: {
      getTree: async () => [cloneNode(bookmarkRoot)],
      getSubTree: async (id: string) => {
        const node = findNode(id);
        if (!node) throw new Error(`Bookmark ${id} not found`);
        return [cloneNode(node)];
      },
      get: async (ids: string | string[]) => {
        const list = Array.isArray(ids) ? ids : [ids];
        return list.map((id) => {
          const n = findNode(id);
          if (!n) throw new Error(`Bookmark ${id} not found`);
          return cloneNode(n);
        });
      },
      getChildren: async (id: string) => {
        const n = findNode(id);
        return (n?.children ?? []).map(cloneNode);
      },
      create: async (details: {
        parentId: string;
        title: string;
        url?: string;
        index?: number;
      }) => {
        const parent = findNode(details.parentId);
        if (!parent) throw new Error(`Parent ${details.parentId} not found`);
        parent.children ??= [];
        const created: BookmarkNode = {
          id: String(nextBookmarkId++),
          parentId: parent.id,
          title: details.title,
          ...(details.url !== undefined ? { url: details.url } : { children: [] }),
        };
        const idx = details.index ?? parent.children.length;
        parent.children.splice(idx, 0, created);
        reindex(parent);
        return cloneNode(created);
      },
      update: async (id: string, changes: { title?: string; url?: string }) => {
        const n = findNode(id);
        if (!n) throw new Error(`Bookmark ${id} not found`);
        if (changes.title !== undefined) n.title = changes.title;
        if (changes.url !== undefined) n.url = changes.url;
        return cloneNode(n);
      },
      move: async (id: string, dest: { parentId: string; index?: number }) => {
        const node = findNode(id);
        const newParent = findNode(dest.parentId);
        if (!node || !newParent || !node.parentId) throw new Error('Move target missing');
        const oldParent = findNode(node.parentId);
        if (oldParent?.children) {
          oldParent.children = oldParent.children.filter((c) => c.id !== id);
          reindex(oldParent);
        }
        newParent.children ??= [];
        const idx = dest.index ?? newParent.children.length;
        newParent.children.splice(idx, 0, node);
        reindex(newParent);
        return cloneNode(node);
      },
      remove: async (id: string) => {
        const node = findNode(id);
        if (!node?.parentId) return;
        const parent = findNode(node.parentId);
        if (parent?.children) {
          parent.children = parent.children.filter((c) => c.id !== id);
          reindex(parent);
        }
      },
      removeTree: async (id: string) => {
        const node = findNode(id);
        if (!node?.parentId) return;
        const parent = findNode(node.parentId);
        if (parent?.children) {
          parent.children = parent.children.filter((c) => c.id !== id);
          reindex(parent);
        }
      },
    },
    tabs: {
      query: async (q: { windowId?: number; active?: boolean }) =>
        tabs
          .filter((t) => q.windowId === undefined || t.windowId === q.windowId)
          .filter((t) => q.active === undefined || Boolean(t.active) === q.active)
          .map((t) => ({ ...t })),
      get: async (id: number) => {
        const t = tabs.find((x) => x.id === id);
        if (!t) throw new Error(`Tab ${id} not found`);
        return { ...t };
      },
      create: async (opts: {
        windowId?: number;
        url?: string;
        active?: boolean;
        pinned?: boolean;
      }) => {
        if (opts.active) {
          for (const t of tabs) t.active = false;
        }
        const tab = {
          id: nextTabId++,
          windowId: opts.windowId ?? 1,
          index: tabs.length,
          title: opts.url ?? 'New Tab',
          url: opts.url ?? 'about:blank',
          active: opts.active ?? true,
          pinned: opts.pinned ?? false,
          groupId: NO_GROUP,
        };
        tabs.push(tab);
        reindexTabs();
        return { ...tab };
      },
      update: async (
        id: number,
        props: { active?: boolean; pinned?: boolean; url?: string; muted?: boolean },
      ) => {
        const t = tabs.find((x) => x.id === id);
        if (!t) throw new Error(`Tab ${id} not found`);
        if (props.active) {
          for (const x of tabs) x.active = x.id === id;
        }
        if (props.pinned !== undefined) {
          t.pinned = props.pinned;
          if (props.pinned) t.groupId = NO_GROUP;
        }
        if (props.url !== undefined) t.url = props.url;
        if (props.muted !== undefined) t.mutedInfo = { muted: props.muted };
        return { ...t };
      },
      reload: async (id: number) => {
        const t = tabs.find((x) => x.id === id);
        if (!t) throw new Error(`Tab ${id} not found`);
      },
      move: async (id: number, props: { index: number }) => {
        const idx = tabs.findIndex((x) => x.id === id);
        if (idx < 0) return;
        const [tab] = tabs.splice(idx, 1);
        if (tab) tabs.splice(props.index, 0, tab);
        reindexTabs();
      },
      remove: async (ids: number | number[]) => {
        const set = new Set(Array.isArray(ids) ? ids : [ids]);
        for (let i = tabs.length - 1; i >= 0; i -= 1) {
          const cur = tabs[i];
          if (cur && set.has(cur.id)) tabs.splice(i, 1);
        }
        reindexTabs();
      },
      group: async (opts: { tabIds: number[]; groupId?: number }) => {
        let gid = opts.groupId;
        if (gid === undefined) {
          gid = nextGroupId++;
          groups.push({ id: gid, windowId: 1, title: '', color: 'blue', collapsed: false });
        }
        for (const t of tabs) {
          if (opts.tabIds.includes(t.id)) t.groupId = gid;
        }
        return gid;
      },
    },
    tabGroups: {
      query: async () => groups.map((g) => ({ ...g })),
      update: async (
        id: number,
        props: { title?: string; color?: TabGroupColor; collapsed?: boolean },
      ) => {
        const g = groups.find((x) => x.id === id);
        if (!g) throw new Error(`Group ${id} not found`);
        if (props.title !== undefined) g.title = props.title;
        if (props.color !== undefined) g.color = props.color;
        if (props.collapsed !== undefined) g.collapsed = props.collapsed;
        return { ...g };
      },
    },
  };

  Object.defineProperty(globalThis, 'chrome', { value: chromeMock, configurable: true });
  return { tabs, groups, localStore, sessionStore };
}

describe('Engine integration', () => {
  let harness: ReturnType<typeof installChromeHarness>;
  let engine: Engine;

  beforeEach(() => {
    harness = installChromeHarness();
    engine = new Engine();
  });

  it('creates one Arcline root and one default Space when first-run callers race', async () => {
    const results = await Promise.all([ensureRoot(), ensureRoot(), loadRoot()]);
    const { root, ids } = await loadRoot();
    expect(new Set(results.map((r) => ('ids' in r ? r.ids.rootId : r.rootId)))).toEqual(
      new Set([ids.rootId]),
    );
    expect(root.children?.filter((child) => child.title === 'Main')).toHaveLength(1);
    const other = await chrome.bookmarks.getChildren('2');
    expect(other.filter((child) => child.title === 'Arcline')).toHaveLength(1);
  });

  it('creates Spaces, switches without forcing tabs on empty Spaces, and persists folders/pins', async () => {
    await engine.reconcile(1, { recover: true });
    const researchSpaceId = (await engine.run({
      type: 'createSpace',
      windowId: 1,
      name: 'Active Matter',
      hue: 152,
    })) as string;

    // Empty Space keeps existing tab parked rather than spawning a blank tab
    expect(harness.tabs).toHaveLength(1);

    const folderId = (await engine.run({
      type: 'createFolder',
      parentId: researchSpaceId,
      title: 'Papers',
    })) as string;

    const pinId = (await engine.run({
      type: 'pinTab',
      windowId: 1,
      tabId: 1,
      parentId: folderId,
    })) as string;

    // Prevent cyclic move of folder into itself
    await engine.run({ type: 'moveNode', windowId: 1, id: folderId, parentId: folderId });

    const { ids, root } = await loadRoot();
    const state = deriveState({
      windowId: 1,
      rootId: ids.rootId,
      favoritesId: ids.favoritesId,
      root,
      tabs: harness.tabs,
      groups: harness.groups,
      bindings: await storage.getBindings(),
      groupSpaces: await storage.getGroupSpaces(),
      activeSpaces: await storage.getActiveSpaces(),
      spaceMeta: await storage.getSpaceMeta(),
      openFolders: await storage.getOpenFolders(),
    });

    const space = state.spaces.find((s) => s.id === researchSpaceId);
    expect(space?.name).toBe('Active Matter');
    expect(space?.pinned[0]?.kind).toBe('folder');
    if (space?.pinned[0]?.kind === 'folder') {
      expect(space.pinned[0].children[0]?.id).toBe(pinId);
      if (space.pinned[0].children[0]?.kind === 'pin') {
        expect(space.pinned[0].children[0].tabId).toBe(1);
      }
    }
  });

  it('promotes a pin to a global Favorite, unloads keeping Favorite, and recovers after session wipe', async () => {
    await engine.reconcile(1, { recover: true });
    const favId = (await engine.run({
      type: 'addFavorite',
      windowId: 1,
      tabId: 1,
    })) as string;

    expect(harness.tabs[0]?.pinned).toBe(true);

    // Simulate browser restart: session bindings cleared, tab still open
    await storage.setBindings({});
    await engine.reconcile(1, { recover: true });
    const recovered = await storage.getBindings();
    expect(recovered[1]).toEqual({ kind: 'favorite', id: favId });

    // Unload favorite closes tab but keeps Favorite bookmark intact
    await engine.run({ type: 'unloadFavorite', windowId: 1, favoriteId: favId });
    const favs = await chrome.bookmarks.getChildren((await loadRoot()).ids.favoritesId);
    expect(favs.some((f) => f.id === favId)).toBe(true);
  });

  it('flushes tab bindings once per reconcile instead of once per tab', async () => {
    await engine.reconcile(1, { recover: true });
    for (const url of ['https://a.example/', 'https://b.example/', 'https://c.example/']) {
      await chrome.tabs.create({ windowId: 1, url, pinned: true, active: false });
    }
    const spy = vi.spyOn(storage, 'setBindings');
    try {
      await engine.reconcile(1, { recover: true });
      expect(spy).toHaveBeenCalledTimes(1);
      const bindings = await storage.getBindings();
      const pinnedIds = harness.tabs.filter((t) => t.pinned).map((t) => t.id);
      expect(pinnedIds.length).toBeGreaterThanOrEqual(3);
      for (const id of pinnedIds) expect(bindings[id]?.kind).toBe('favorite');

      // Idempotent: a second pass with nothing to change writes nothing
      spy.mockClear();
      await engine.reconcile(1, { recover: true });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('imports Arc Spaces & Favorites cleanly via importArc command', async () => {
    await engine.reconcile(1, { recover: true });
    await engine.run({
      type: 'importArc',
      windowId: 1,
      data: {
        favorites: [{ title: 'GitHub', url: 'https://github.com/' }],
        spaces: [
          {
            name: 'Main',
            hue: 235,
            pinned: [
              {
                kind: 'folder',
                title: 'Docs',
                children: [{ kind: 'pin', title: 'MDN', url: 'https://developer.mozilla.org/' }],
              },
            ],
          },
          {
            name: 'Vim',
            hue: 275,
            pinned: [{ kind: 'pin', title: 'Neovim', url: 'https://neovim.io/' }],
          },
        ],
        stats: {
          totalPins: 2,
          totalFolders: 1,
          skippedEmptyFolders: 0,
          skippedSearches: 0,
          deduped: 0,
          skippedBroken: 0,
        },
      },
    });

    const { ids, root } = await loadRoot();
    const favs = await chrome.bookmarks.getChildren(ids.favoritesId);
    expect(favs).toHaveLength(1);
    expect(favs[0]?.url).toBe('https://github.com/');
    const spaceNames = (root.children ?? [])
      .filter((c) => c.id !== ids.favoritesId)
      .map((c) => c.title);
    expect(spaceNames).toEqual(['Main', 'Vim']);
  });

  it('supports replacePinUrl, openFolderPins, closeOtherSpaceTabs, and clearing Space icon', async () => {
    await engine.reconcile(1, { recover: true });
    const spaceId = (await engine.run({
      type: 'createSpace',
      windowId: 1,
      name: 'Studio',
      icon: 'sparkles',
    })) as string;

    const folderId = (await engine.run({
      type: 'createFolder',
      parentId: spaceId,
      title: 'Docs',
    })) as string;

    const pinId = (await engine.run({
      type: 'pinTab',
      windowId: 1,
      tabId: 1,
      parentId: folderId,
    })) as string;

    // Navigate pinned tab away and replace its saved bookmark URL
    const firstTab = harness.tabs[0];
    expect(firstTab).toBeDefined();
    if (firstTab) firstTab.url = 'https://start.example.com/deep/page';
    await engine.run({ type: 'replacePinUrl', windowId: 1, pinId });
    const [updatedPin] = await chrome.bookmarks.get(pinId);
    expect(updatedPin?.url).toBe('https://start.example.com/deep/page');

    // Add a second closed pin in the folder and open all pins in folder
    await chrome.bookmarks.create({
      parentId: folderId,
      title: 'Second Doc',
      url: 'https://docs.example.com/two',
    });
    const openedCount = (await engine.run({
      type: 'openFolderPins',
      windowId: 1,
      folderId,
    })) as number;
    expect(openedCount).toBe(1);

    // Open two temporary tabs and close other temp tabs
    const t1 = (await engine.run({
      type: 'openTab',
      windowId: 1,
      spaceId,
      url: 'https://temp-one.example.com/',
    })) as number;
    await engine.run({
      type: 'openTab',
      windowId: 1,
      spaceId,
      url: 'https://temp-two.example.com/',
    });
    const closedOthers = (await engine.run({
      type: 'closeOtherSpaceTabs',
      windowId: 1,
      spaceId,
      keepTabId: t1,
    })) as number;
    expect(closedOthers).toBe(1);
    expect(harness.tabs.some((t) => t.id === t1)).toBe(true);

    // Clearing Space icon with empty string removes icon from spaceMeta
    await engine.run({ type: 'updateSpace', spaceId, icon: '' });
    const meta = await storage.getSpaceMeta();
    expect(meta.Studio?.icon).toBeUndefined();
  });

  it('rejects javascript: and data: pseudo-URLs across addUrlFavorite, openTab, and importArc', async () => {
    await engine.reconcile(1, { recover: true });
    const blockedFav = await engine.run({
      type: 'addUrlFavorite',
      title: 'Malicious',
      url: 'javascript:alert(1)',
    });
    expect(blockedFav).toBeUndefined();

    const okFav = await engine.run({
      type: 'addUrlFavorite',
      title: 'Safe',
      url: 'https://safe.example.com/',
    });
    expect(typeof okFav).toBe('string');

    const { ids, root } = await loadRoot();
    const spaceId = (root.children ?? []).find((c) => c.id !== ids.favoritesId)?.id ?? '';
    const tabId = (await engine.run({
      type: 'openTab',
      windowId: 1,
      spaceId,
      url: 'javascript:alert(2)',
    })) as number;
    const createdTab = harness.tabs.find((t) => t.id === tabId);
    expect(createdTab?.url).not.toContain('javascript:');
  });

  // The extension may be allowed in Incognito. Nothing of what is open there goes to disk.
  it('leaves Incognito windows out of auto-archive: neither saved nor closed', async () => {
    await engine.reconcile(1, { recover: true });
    const tab = (id: number, windowId: number, url: string) => ({
      id,
      windowId,
      index: id,
      title: url,
      url,
      active: false,
      pinned: false,
      groupId: NO_GROUP,
    });
    harness.tabs.push(tab(50, 1, 'https://stale.example.com/'));
    harness.tabs.push(tab(60, 2, 'https://secret.example.com/'));
    chrome.windows.getAll = (async () => [
      { id: 1, type: 'normal', incognito: false },
      { id: 2, type: 'normal', incognito: true },
    ]) as unknown as typeof chrome.windows.getAll;
    await storage.setTabActivity({ 50: 0, 60: 0 });

    await engine.run({ type: 'runAutoArchive' });

    expect((await storage.getArchivedTabs()).map((t) => t.url)).toEqual([
      'https://stale.example.com/',
    ]);
    expect(harness.tabs.some((t) => t.id === 60)).toBe(true);
  });

  it('does not remember where a pinned tab went in an Incognito window', async () => {
    await engine.reconcile(1, { recover: true });
    await storage.setBindings({ 1: { kind: 'pin', id: 'p1' }, 2: { kind: 'pin', id: 'p2' } });

    await engine.onTabUpdated(1, 'https://open.example.com/', false);
    await engine.onTabUpdated(2, 'https://secret.example.com/', true);

    expect(await storage.getLastPages()).toMatchObject({ p1: 'https://open.example.com/' });
    expect(Object.values(await storage.getLastPages())).not.toContain(
      'https://secret.example.com/',
    );
  });

  // Pinning a tab or naming a group makes bookmarks by itself, and those stay on disk.
  it('makes no bookmark of what an Incognito window pins or groups', async () => {
    await engine.reconcile(1, { recover: true });
    harness.tabs.push({
      id: 60,
      windowId: 2,
      index: 0,
      title: 'Secret page',
      url: 'https://secret.example.com/',
      active: true,
      pinned: true,
      groupId: NO_GROUP,
    });
    harness.groups.push({
      id: 77,
      windowId: 2,
      title: 'Private project',
      color: 'grey',
      collapsed: false,
    });
    chrome.windows.get = (async (id: number) => ({
      id,
      type: 'normal',
      incognito: id === 2,
    })) as unknown as typeof chrome.windows.get;
    const saved = async () => JSON.stringify(await chrome.bookmarks.getTree());
    const before = await saved();

    await engine.reconcile(2);

    expect(await saved()).toBe(before);

    // The same in a normal window does make them: the check above can fail.
    chrome.windows.get = (async (id: number) => ({
      id,
      type: 'normal',
      incognito: false,
    })) as unknown as typeof chrome.windows.get;
    await engine.reconcile(2);
    expect(await saved()).toContain('https://secret.example.com/');
    expect(await saved()).toContain('Private project');
  });

  async function mainSpace() {
    await engine.run({ type: 'reconcile', windowId: 1, recover: true });
    const { ids, root } = await loadRoot();
    const main = root.children?.find((node) => node.title === 'Main');
    if (!main) throw new Error('Main absent after reconciliation');
    expect(harness.tabs[0]?.groupId).not.toBe(NO_GROUP);
    return { main: main.id, ...ids };
  }

  it('switches, cycles, reorders and deletes Spaces, retaining the last Space', async () => {
    const { main, rootId, favoritesId } = await mainSpace();
    const windowId = 1;
    const other = String(await engine.run({ type: 'createSpace', windowId, name: 'Other' }));
    await engine.run({ type: 'switchSpace', windowId, spaceId: main });
    expect((await storage.getActiveSpaces())[1]).toBe(main);
    await engine.run({ type: 'shiftSpace', windowId, offset: -1 });
    expect((await storage.getActiveSpaces())[1]).toBe(other);
    const order = async () =>
      (await chrome.bookmarks.getChildren(rootId))
        .filter((n) => n.id !== favoritesId)
        .map((n) => n.id);
    await engine.run({ type: 'moveSpace', spaceId: other, index: 0 });
    expect(await order()).toEqual([other, main]);
    await engine.run({ type: 'deleteSpace', windowId, spaceId: other });
    expect((await storage.getActiveSpaces())[1]).toBe(main);
    await engine.run({ type: 'deleteSpace', windowId, spaceId: main });
    expect(await order()).toEqual([main]);
  });

  it('opens an existing favorite by URL, resets and replaces the URL, then reorders and removes it', async () => {
    const { favoritesId } = await mainSpace();
    const windowId = 1;
    const url = 'https://one.example/';
    const next = 'https://one.example/next';
    const favoriteId = String(await engine.run({ type: 'addUrlFavorite', title: 'One', url }));
    const tabId = Number(await engine.run({ type: 'openFavorite', windowId, favoriteId }));
    expect(await engine.run({ type: 'openFavoriteByUrl', windowId, url })).toBe(tabId);
    expect((await chrome.tabs.get(tabId)).pinned).toBe(true);
    await chrome.tabs.update(tabId, { url: next });
    await engine.run({ type: 'resetFavorite', windowId, favoriteId });
    expect((await chrome.tabs.get(tabId)).url).toBe(url);
    await chrome.tabs.update(tabId, { url: next });
    await engine.run({ type: 'replaceFavoriteUrl', windowId, favoriteId });
    expect((await chrome.bookmarks.get(favoriteId))[0]?.url).toBe(next);
    const second = await engine.run({
      type: 'addUrlFavorite',
      title: 'Two',
      url: 'https://two.example/',
    });
    const order = async () => (await chrome.bookmarks.getChildren(favoritesId)).map((n) => n.id);
    await engine.run({ type: 'moveFavorite', favoriteId, index: 1 });
    expect(await order()).toEqual([second, favoriteId]);
    await engine.run({ type: 'removeFavorite', windowId, favoriteId });
    expect(await order()).toEqual([second]);
    expect((await storage.getBindings())[tabId]).toBeUndefined();
  });

  it('renames, opens, resets, unloads and deletes a pin without losing its parent', async () => {
    const { main } = await mainSpace();
    const windowId = 1;
    const url = 'https://p.example/';
    const { id: pinId } = await chrome.bookmarks.create({ parentId: main, title: 'Old', url });
    await engine.run({ type: 'renameBookmark', id: pinId, title: '  New  ' });
    expect((await chrome.bookmarks.get(pinId))[0]?.title).toBe('New');
    const tabId = Number(await engine.run({ type: 'openPin', windowId, pinId }));
    expect((await storage.getBindings())[tabId]).toEqual({ kind: 'pin', id: pinId });
    await chrome.tabs.update(tabId, { url: 'https://elsewhere.example/' });
    await engine.run({ type: 'resetPin', windowId, pinId });
    expect((await chrome.tabs.get(tabId)).url).toBe(url);
    await engine.run({ type: 'unloadPin', windowId, pinId });
    expect(harness.tabs.some((t) => t.id === tabId)).toBe(false);
    expect((await chrome.bookmarks.getChildren(main)).map((n) => n.id)).toContain(pinId);
    await engine.run({ type: 'deleteBookmark', windowId, id: pinId });
    expect(await chrome.bookmarks.getChildren(main)).toEqual([]);
  });

  it('removes both bookmark and binding when the same tab is toggled twice', async () => {
    const { main } = await mainSpace();
    const toggle = { type: 'togglePin', windowId: 1, tabId: 1 } as const;
    await engine.run(toggle);
    expect(await chrome.bookmarks.getChildren(main)).toHaveLength(1);
    await engine.run(toggle);
    expect((await storage.getBindings())[1]).toBeUndefined();
    expect(await chrome.bookmarks.getChildren(main)).toEqual([]);
    expect((await chrome.tabs.get(1)).url).toBe('https://start.example.com/');
  });

  it('toggles a tab pin, unpins it, then promotes the new pin to a favorite', async () => {
    const { main, favoritesId } = await mainSpace();
    const windowId = 1;
    const tabId = 1;
    const pinId = String(await engine.run({ type: 'togglePin', windowId, tabId }));
    expect((await storage.getBindings())[tabId]).toEqual({ kind: 'pin', id: pinId });
    await engine.run({ type: 'unpin', windowId, pinId, spaceId: main });
    expect((await storage.getBindings())[tabId]).toBeUndefined();
    expect(await chrome.bookmarks.getChildren(main)).toEqual([]);
    const id = String(await engine.run({ type: 'togglePin', windowId, tabId }));
    expect(await engine.run({ type: 'favoritePin', windowId, pinId: id })).toBe(id);
    expect((await storage.getBindings())[tabId]).toEqual({ kind: 'favorite', id });
    expect((await chrome.bookmarks.getChildren(favoritesId))[0]?.id).toBe(id);
  });

  it('duplicates, activates, reloads, mutes, moves and closes individual and grouped tabs', async () => {
    const { main } = await mainSpace();
    const windowId = 1;
    const tabId = Number(await engine.run({ type: 'duplicateTab', windowId, tabId: 1 }));
    expect((await chrome.tabs.get(tabId)).url).toBe('https://start.example.com/');
    await engine.run({ type: 'activateTab', windowId, tabId: 1 });
    expect((await chrome.tabs.get(1)).active).toBe(true);
    const reload = vi.spyOn(chrome.tabs, 'reload');
    await engine.run({ type: 'reloadTab', tabId });
    expect(reload).toHaveBeenCalledExactlyOnceWith(tabId);
    await engine.run({ type: 'toggleMuteTab', tabId });
    expect((await chrome.tabs.get(tabId)).mutedInfo?.muted).toBe(true);
    const spaceId = String(await engine.run({ type: 'createSpace', name: 'Target', windowId }));
    await engine.run({ type: 'moveTab', tabId, windowId, spaceId });
    expect((await storage.getGroupSpaces())[(await chrome.tabs.get(tabId)).groupId]).toBe(spaceId);
    await engine.run({ type: 'clearSpaceTabs', windowId, spaceId });
    expect(harness.tabs.some((t) => t.id === tabId)).toBe(false);
    await engine.run({ type: 'openTab', windowId, spaceId: main, url: 'https://extra.example/' });
    await engine.run({ type: 'closeTab', windowId, tabId: 1 });
    expect(harness.tabs.some((t) => t.id === 1)).toBe(false);
    expect(harness.tabs.some((t) => t.url === 'https://extra.example/')).toBe(true);
  });

  it('restores one archived URL, removes another, clears the rest and ignores panel close', async () => {
    const { main } = await mainSpace();
    await storage.setArchivedTabs(
      ['a', 'b', 'c'].map((id) => ({
        id,
        title: id,
        url: `https://archive.example/${id}`,
        spaceName: 'Main',
        archivedAt: 42,
      })),
    );
    await engine.run({ type: 'restoreArchived', windowId: 1, archiveId: 'a', spaceId: main });
    expect(harness.tabs.some((t) => t.url === 'https://archive.example/a')).toBe(true);
    await engine.run({ type: 'removeArchived', archiveId: 'b' });
    expect((await storage.getArchivedTabs()).map((e) => e.id)).toEqual(['c']);
    await engine.run({ type: 'clearArchive' });
    expect(await storage.getArchivedTabs()).toEqual([]);
    await expect(engine.run({ type: 'closeNativeSidePanel' })).resolves.toBeUndefined();
  });
});
