import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_KEY_PREFIX } from '../core/tab-previews';
import { createTabPreviews } from './tab-previews';

const session: Record<string, unknown> = {};
const captureVisibleTab = vi.fn(async () => 'data:image/jpeg;base64,AAAA');
const listener = { addListener: () => undefined };
const tab = { id: 1, url: 'https://example.com/', status: 'complete' };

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
      sendMessage: async () => ({ clear: true }),
      captureVisibleTab,
      onActivated: listener,
      onUpdated: listener,
      onRemoved: listener,
      onReplaced: listener,
    },
    windows: {
      get: async () => ({ state: 'normal' }),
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
      dockedShare: calls++ === 0 ? 0.25 : 0,
    }));
    await make(async () => true).captureAtHotkey(1);
    await settle();
    expect(captureVisibleTab).toHaveBeenCalledOnce();
    expect(pictures()).toEqual([]);
  });
});
