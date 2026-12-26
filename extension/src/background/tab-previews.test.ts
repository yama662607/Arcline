import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_KEY_PREFIX } from '../core/tab-previews';
import { createTabPreviews } from './tab-previews';

const session: Record<string, unknown> = {};
const captureVisibleTab = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
const listener = { addListener: () => undefined };
const tab = { id: 1, incognito: false, url: 'https://example.com/', status: 'complete' };

const pictures = () => Object.keys(session).filter((key) => key.startsWith(PREVIEW_KEY_PREFIX));
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(() => {
  for (const key of Object.keys(session)) delete session[key];
  captureVisibleTab.mockClear();
  // Only what shrinking the picture needs: the size of the image and a canvas that returns bytes.
  vi.stubGlobal('createImageBitmap', async () => ({ width: 960, height: 600, close: () => {} }));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: () => {} };
      }
      async convertToBlob() {
        return new Blob(['picture']);
      }
    },
  );
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: async (key: string | null) =>
          key === null ? { ...session } : { [key]: session[key] },
        set: async (entries: Record<string, unknown>) => void Object.assign(session, entries),
        remove: async (keys: string | string[]) => {
          for (const key of [keys].flat()) delete session[key];
        },
      },
    },
    tabs: {
      query: async () => [tab],
      get: async () => tab,
      sendMessage: async () => ({ clear: true, dockedShare: 0, revision: 'original' }),
      captureVisibleTab,
      onActivated: listener,
      onUpdated: listener,
      onRemoved: listener,
      onReplaced: listener,
    },
    windows: {
      get: async () => ({ state: 'normal', incognito: false }),
      onFocusChanged: listener,
      WINDOW_ID_NONE: -1,
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

const make = (isEnabled: () => Promise<boolean>) =>
  createTabPreviews({ isSwitcherOpen: () => false, isEnabled });

describe('page pictures and the setting', () => {
  it('takes and keeps a picture while on', async () => {
    await make(async () => true).captureAtHotkey(1);
    await settle();
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    expect(pictures()).toHaveLength(1);
  });

  it('does not so much as look at the page while off', async () => {
    await make(async () => false).captureAtHotkey(1);
    await settle();
    expect(captureVisibleTab).not.toHaveBeenCalled();
    expect(pictures()).toEqual([]);
  });

  it('keeps nothing of a picture taken just before it was turned off', async () => {
    let asked = 0;
    await make(async () => asked++ === 0).captureAtHotkey(1);
    await settle();
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    expect(pictures()).toEqual([]);
  });

  it('drops every picture held when asked to', async () => {
    const previews = make(async () => true);
    await previews.captureAtHotkey(1);
    await settle();
    previews.clear();
    await settle();
    expect(pictures()).toEqual([]);
  });

  it('drops a picture if the docked sidebar width changed during capture', async () => {
    let calls = 0;
    (chrome.tabs as { sendMessage: unknown }).sendMessage = vi.fn(async () => ({
      clear: true,
      revision: 'original',
      dockedShare: calls++ === 0 ? 0.25 : 0,
    }));
    await make(async () => true).captureAtHotkey(1);
    await settle();
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    expect(pictures()).toEqual([]);
  });
});

describe('capture boundaries', () => {
  it.each([
    undefined,
    {},
    { clear: true, dockedShare: Number.NaN, revision: 'original' },
    { clear: true, dockedShare: -0.1, revision: 'original' },
    { clear: true, dockedShare: 1, revision: 'original' },
  ])('skips web pages without a valid clear reply (%j)', async (reply) => {
    (chrome.tabs as { sendMessage: unknown }).sendMessage = vi.fn(async () => reply);
    await make(async () => true).captureAtHotkey(1);
    expect(captureVisibleTab).not.toHaveBeenCalled();
  });

  it('keeps file previews without a content script', async () => {
    const file = { ...tab, url: 'file:///tmp/example.txt' };
    Object.assign(chrome.tabs, {
      query: async () => [file],
      get: async () => file,
      sendMessage: async () => {
        throw new Error('No content script');
      },
    });
    await make(async () => true).captureAtHotkey(1);
    await vi.waitFor(() => expect(pictures()).toHaveLength(1));
  });

  it.each(['window', 'tab'])(
    'requires a positive ordinary browsing signal from the %s',
    async (source) => {
      if (source === 'window')
        Object.assign(chrome.windows, { get: async () => ({ state: 'normal' }) });
      else Object.assign(chrome.tabs, { query: async () => [{ ...tab, incognito: undefined }] });
      await make(async () => true).captureAtHotkey(1);
      expect(captureVisibleTab).not.toHaveBeenCalled();
    },
  );

  it('cannot save a preview if the tab browsing mode is lost during conversion', async () => {
    Object.assign(chrome.tabs, { get: async () => ({ ...tab, incognito: undefined }) });
    await make(async () => true).captureAtHotkey(1);
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    await settle();
    expect(pictures()).toEqual([]);
  });

  it('does not capture Incognito windows, even with a stale active tab', async () => {
    Object.assign(chrome.windows, { get: async () => ({ state: 'normal', incognito: true }) });
    await make(async () => true).captureAtHotkey(1);
    expect(captureVisibleTab).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    { clear: true, dockedShare: 0.2505, revision: 'original' },
    { clear: true, dockedShare: 0.25, revision: 'next' },
    { clear: true, dockedShare: NaN, revision: 'original' },
  ])('discards the capture if confirmation changed or was lost (%j)', async (reply) => {
    let first = true;
    Object.assign(chrome.tabs, {
      sendMessage: async () => {
        if (!first) return reply;
        first = false;
        return { clear: true, dockedShare: 0.25, revision: 'original' };
      },
    });
    await make(async () => true).captureAtHotkey(1);
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    await settle();
    expect(pictures()).toEqual([]);
  });

  it('drops a capture if the tab navigated while the bitmap was being made', async () => {
    const get = vi.fn(async () => ({ ...tab, url: 'https://example.com/next' }));
    Object.assign(chrome.tabs, { get });
    await make(async () => true).captureAtHotkey(1);
    await vi.waitFor(() => expect(get).toHaveBeenCalled());
    expect(pictures()).toEqual([]);
  });

  it('cannot repopulate the cache after clear, even if pictures were immediately turned back on', async () => {
    const previews = make(async () => true);
    await previews.captureAtHotkey(1);
    previews.clear();
    await settle();
    expect(pictures()).toEqual([]);
  });

  it('removes old Incognito and malformed entries at startup', async () => {
    const key = PREVIEW_KEY_PREFIX + tab.id;
    session[key] = { data: 'old', url: tab.url, at: 0 };
    session[PREVIEW_KEY_PREFIX + 2] = { data: 'incomplete' };
    session[PREVIEW_KEY_PREFIX + 3] = { data: 'unknown', url: tab.url, at: 0 };
    Object.assign(chrome.tabs, {
      query: async () => [
        { ...tab, incognito: true },
        { ...tab, id: 2 },
        { ...tab, id: 3, incognito: undefined },
      ],
    });
    make(async () => true);
    await settle();
    expect(pictures()).toEqual([]);
  });
});

it('discards a bitmap taken across a switch away and back in the same window', async () => {
  let activated: ((event: { windowId: number; tabId: number }) => void) | undefined;
  Object.assign(chrome.tabs, {
    onActivated: {
      addListener: (callback: typeof activated) => {
        activated = callback;
      },
    },
  });
  const previews = make(async () => true);
  captureVisibleTab.mockImplementationOnce(async () => {
    activated?.({ windowId: 1, tabId: 2 });
    activated?.({ windowId: 1, tabId: 1 });
    return 'data:image/jpeg;base64,AAAA';
  });
  try {
    await previews.captureAtHotkey(1);
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    await settle();
    expect(pictures()).toEqual([]);
  } finally {
    previews.clear();
  }
});

it('a slow conversion cannot overwrite a later picture of the same tab and URL', async () => {
  let finishFirst: ((data: Blob) => void) | undefined;
  let count = 0;
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: () => {} };
      }
      async convertToBlob() {
        if (++count === 1)
          return new Promise<Blob>((resolve) => {
            finishFirst = resolve;
          });
        return new Blob(['latest']);
      }
    },
  );
  const clock = vi.spyOn(Date, 'now');
  try {
    const previews = make(async () => true);
    await previews.captureAtHotkey(1);
    await vi.waitFor(() => expect(finishFirst).toBeDefined());
    clock.mockReturnValue(Date.now() + 600);
    await previews.captureAtHotkey(1);
    const key = PREVIEW_KEY_PREFIX + tab.id;
    await vi.waitFor(() =>
      expect(session[key]).toMatchObject({ data: `data:image/webp;base64,${btoa('latest')}` }),
    );
    finishFirst?.(new Blob(['earlier']));
    await settle();
    expect(session[key]).toMatchObject({ data: `data:image/webp;base64,${btoa('latest')}` });
  } finally {
    clock.mockRestore();
  }
});
