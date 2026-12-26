import { debugWarn } from '../shared/debug-log';
import {
  isCapturableUrl,
  PREVIEW_HEIGHT,
  PREVIEW_INDEX_KEY,
  PREVIEW_WIDTH,
  type PreviewEntry,
  type PreviewIndex,
  previewCrop,
  PREVIEW_KEY_PREFIX,
  previewKey,
  previewsToEvict,
} from '../core/tab-previews';

/** Long enough for a page that just came forward or finished loading to paint. */
const SETTLE_MS = 700;
/** Chrome allows two captures a second per extension. */
const MIN_GAP_MS = 550;

export interface TabPreviewsDeps {
  /** The switcher's list is on screen: a capture now would show it instead of the page. */
  isSwitcherOpen: () => boolean;
  /** The user's choice: off, nothing is captured or kept. */
  isEnabled: () => Promise<boolean>;
}

/**
 * Captures the tab in front once it has settled, keeps a small WebP of it in storage.session
 * (memory only, cleared when the browser quits), and drops it when the tab closes. Only the tab
 * in front of a window can be captured, so a tab shows a preview once it has been looked at.
 */
export function createTabPreviews(deps: TabPreviewsDeps) {
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let lastCaptureAt = 0;
  // Detect A → B → A changes even when both active-tab queries return A.
  const capturing = new Map<number, symbol>();
  // A confirmed hotkey shot can finish after leaving the tab. Only a newer shot of the
  // same tab, navigation, eviction on close or turning pictures off should supersede it.
  const converting = new Map<number, symbol>();
  let writes: Promise<void> = Promise.resolve();

  function schedule(windowId: number, delay = SETTLE_MS): void {
    clearTimeout(timers.get(windowId));
    timers.set(
      windowId,
      setTimeout(() => {
        timers.delete(windowId);
        void capture(windowId, false).catch(debugWarn('previews: capture'));
      }, delay),
    );
  }

  async function shrink(dataUrl: string, dockedShare: number): Promise<string> {
    const blob = await (await fetch(dataUrl)).blob();
    const full = await createImageBitmap(blob);
    const crop = previewCrop(full.width, full.height, dockedShare);
    full.close();
    const small = await createImageBitmap(blob, crop.sx, crop.sy, crop.sw, crop.sh, {
      resizeWidth: PREVIEW_WIDTH,
      resizeHeight: PREVIEW_HEIGHT,
      resizeQuality: 'medium',
    });
    let webp: Blob;
    try {
      const canvas = new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d context');
      context.drawImage(small, 0, 0);
      webp = await canvas.convertToBlob({ type: 'image/webp', quality: 0.6 });
    } finally {
      small.close();
    }
    const bytes = new Uint8Array(await webp.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return `data:image/webp;base64,${btoa(binary)}`;
  }

  async function readIndex(): Promise<PreviewIndex> {
    const stored = await chrome.storage.session.get(PREVIEW_INDEX_KEY);
    return { ...((stored[PREVIEW_INDEX_KEY] as PreviewIndex | undefined) ?? {}) };
  }

  /** Index updates run one after another, so two writes cannot drop each other's entry. */
  function queue(label: string, work: () => Promise<void>): Promise<void> {
    writes = writes.then(work).catch(debugWarn(`previews: ${label}`));
    return writes;
  }

  function save(tabId: number, url: string, data: string, attempt: symbol): Promise<void> {
    return queue('save', async () => {
      // The tab may have closed while the picture was being made: its `forget` has run already.
      // Pictures may have been turned off meanwhile too, and `clear` run.
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (
        tab?.incognito !== false ||
        tab.url !== url ||
        !(await deps.isEnabled()) ||
        converting.get(tabId) !== attempt
      )
        return;
      const at = Date.now();
      const index = await readIndex();
      if (converting.get(tabId) !== attempt) return;
      index[tabId] = { at, bytes: data.length + url.length };
      const drop = previewsToEvict(index);
      for (const id of drop) delete index[id];
      // Room first: entries outside the index would hold memory the limits do not count.
      if (drop.length > 0) await chrome.storage.session.remove(drop.map(previewKey));
      if (drop.includes(tabId)) {
        await chrome.storage.session.set({ [PREVIEW_INDEX_KEY]: index });
        return;
      }
      const entry: PreviewEntry = { url, at, data };
      await chrome.storage.session.set({ [previewKey(tabId)]: entry, [PREVIEW_INDEX_KEY]: index });
    });
  }

  function clear(): void {
    converting.clear();
    capturing.clear();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    void queue('clear', async () => {
      const all = await chrome.storage.session.get(null);
      const held = Object.keys(all).filter((key) => key.startsWith(PREVIEW_KEY_PREFIX));
      await chrome.storage.session.remove([...held, PREVIEW_INDEX_KEY]);
    });
  }

  function forget(tabId: number): void {
    converting.delete(tabId);
    void queue('forget', async () => {
      await chrome.storage.session.remove(previewKey(tabId));
      const index = await readIndex();
      if (!(tabId in index)) return;
      delete index[tabId];
      await chrome.storage.session.set({ [PREVIEW_INDEX_KEY]: index });
    });
  }

  /**
   * As the Service Worker starts: the index is rebuilt from the pictures actually stored, and
   * pictures of tabs that are gone (closed while it was stopped, or left by a write cut short)
   * are dropped, so the limits count everything held.
   */
  function reconcile(): void {
    void queue('reconcile', async () => {
      const [all, tabs] = await Promise.all([
        chrome.storage.session.get(null),
        chrome.tabs.query({}),
      ]);
      const open = new Set(tabs.filter((t) => t.incognito === false).map((t) => t.id));
      const enabled =
        !Object.keys(all).some((key) => key.startsWith(PREVIEW_KEY_PREFIX)) ||
        (await deps.isEnabled());
      const index: PreviewIndex = {};
      const gone: string[] = [];
      for (const [key, value] of Object.entries(all)) {
        if (!key.startsWith(PREVIEW_KEY_PREFIX)) continue;
        const id = Number(key.slice(PREVIEW_KEY_PREFIX.length));
        const entry = value as PreviewEntry;
        if (
          !enabled ||
          !open.has(id) ||
          typeof entry?.data !== 'string' ||
          typeof entry.url !== 'string' ||
          !Number.isFinite(entry.at)
        )
          gone.push(key);
        else index[id] = { at: entry.at, bytes: entry.data.length + entry.url.length };
      }
      const drop = previewsToEvict(index);
      for (const id of drop) delete index[id];
      gone.push(...drop.map(previewKey));
      if (gone.length > 0) await chrome.storage.session.remove(gone);
      await chrome.storage.session.set({ [PREVIEW_INDEX_KEY]: index });
    });
  }

  /** null means covered (try again later), undefined means no trustworthy reading. */
  async function pageClear(tabId: number, url: string) {
    // The manifest never injects the overlay in files. On HTTP(S) an unreachable
    // script can still have a visible panel, for example during an extension update.
    if (url.startsWith('file:')) return { dockedShare: 0, revision: '' };
    const page = (await chrome.tabs
      .sendMessage(tabId, { arclinePreviewClear: true }, { frameId: 0 })
      .catch(() => undefined)) as
      | { clear?: boolean; dockedShare?: number; revision?: string }
      | undefined;
    if (page?.clear === false) return null;
    if (page?.clear !== true || typeof page.revision !== 'string') return;
    const share = page.dockedShare;
    if (typeof share !== 'number' || !Number.isFinite(share) || share < 0 || share >= 1) return;
    return { dockedShare: share, revision: page.revision };
  }

  /**
   * `atHotkey`: the switcher was just asked for. Its list is still invisible (it shows only once
   * drawn), so this is the freshest picture of the tab the user is about to leave; if the list was
   * drawn by the time the picture came back, the picture is dropped.
   */
  async function capture(
    windowId: number,
    atHotkey: boolean,
    taken: () => void = () => undefined,
  ): Promise<void> {
    if (!atHotkey && deps.isSwitcherOpen()) {
      schedule(windowId, SETTLE_MS);
      return;
    }
    const wait = lastCaptureAt + MIN_GAP_MS - Date.now();
    if (wait > 0) {
      if (!atHotkey) schedule(windowId, wait);
      return;
    }
    const attempt = Symbol();
    capturing.set(windowId, attempt);
    try {
      const [[tab], win, enabled] = await Promise.all([
        chrome.tabs.query({ active: true, windowId }),
        chrome.windows.get(windowId).catch(() => null),
        deps.isEnabled(),
      ]);
      if (
        !enabled ||
        tab?.id === undefined ||
        tab.incognito !== false ||
        tab.discarded ||
        tab.status !== 'complete' ||
        !tab.url ||
        !isCapturableUrl(tab.url) ||
        win?.incognito !== false ||
        win.state === 'minimized'
      )
        return;
      const before = await pageClear(tab.id, tab.url);
      if (capturing.get(windowId) !== attempt) return;
      if (!before) {
        if (!atHotkey && before === null) schedule(windowId, SETTLE_MS * 3);
        return;
      }
      // Reserve the gap next to the actual capture, after any slow page responses.
      const remaining = lastCaptureAt + MIN_GAP_MS - Date.now();
      if (remaining > 0) {
        if (!atHotkey) schedule(windowId, remaining);
        return;
      }
      lastCaptureAt = Date.now();
      const shot = await chrome.tabs
        .captureVisibleTab(windowId, { format: 'jpeg', quality: 85 })
        .catch(() => null);
      if (!shot) return;
      const [[after], confirmed] = await Promise.all([
        chrome.tabs.query({ active: true, windowId }),
        pageClear(tab.id, tab.url),
      ]);
      if (
        capturing.get(windowId) !== attempt ||
        after?.id !== tab.id ||
        after.incognito !== false ||
        after.discarded ||
        after.status !== 'complete' ||
        after.url !== tab.url ||
        !confirmed ||
        before.dockedShare !== confirmed.dockedShare ||
        before.revision !== confirmed.revision ||
        (!atHotkey && deps.isSwitcherOpen())
      )
        return;
      converting.set(tab.id, attempt);
      taken();
      try {
        const data = await shrink(shot, before.dockedShare);
        await save(tab.id, tab.url, data, attempt);
      } finally {
        if (converting.get(tab.id) === attempt) converting.delete(tab.id);
      }
    } finally {
      if (capturing.get(windowId) === attempt) capturing.delete(windowId);
    }
  }

  chrome.tabs.onActivated.addListener(({ windowId }) => {
    capturing.delete(windowId);
    schedule(windowId);
  });
  chrome.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.url || change.status === 'loading') {
      converting.delete(id);
      if (tab.active) capturing.delete(tab.windowId);
    }
    if (tab.active && (change.status === 'complete' || change.url)) schedule(tab.windowId);
  });
  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId !== chrome.windows.WINDOW_ID_NONE) schedule(windowId);
  });
  chrome.tabs.onRemoved.addListener((tabId) => forget(tabId));
  // Prerendering swaps a tab for a new one: the old id's picture is of a page no longer shown.
  chrome.tabs.onReplaced.addListener((_added, removed) => forget(removed));
  reconcile();

  return {
    /** Drops every picture held: the user turned them off. */
    clear,
    /**
     * Called as the switcher hotkey opens a new session in `windowId`, before its list is shown.
     * Resolves once the picture is taken (or skipped); shrinking and saving go on after.
     */
    captureAtHotkey(windowId: number): Promise<void> {
      return new Promise<void>((resolve) => {
        void capture(windowId, true, resolve)
          .catch(debugWarn('previews: capture at hotkey'))
          .finally(resolve);
      });
    },
  };
}
