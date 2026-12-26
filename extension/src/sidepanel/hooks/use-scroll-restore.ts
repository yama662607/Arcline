import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';
import { debugWarn } from '../../shared/debug-log';

const SIDEBAR_SCROLL_STORAGE_KEY = 'arcline:sidebarScroll';

export interface ScrollRestoreOptions {
  scrollRef: RefObject<HTMLElement | null>;
  /** Storage key for the current (windowId, spaceId); null disables persistence. */
  scrollKey: string | null;
  /** Skip saving/restoring (e.g. while search results replace the tree). */
  paused: boolean;
  /** Restore only once the Space content has rendered. */
  ready: boolean;
}

/**
 * Persists the sidebar scroll position per (window, Space) in session storage and restores it on
 * mount, Space switch, tab return, and when another Arcline surface saves a newer position.
 */
export function useScrollRestore({ scrollRef, scrollKey, paused, ready }: ScrollRestoreOptions): {
  handleMainScroll: () => void;
  flushScrollTop: () => void;
} {
  const actions = useRef<{ scroll: () => void; flush: () => void } | null>(null);
  const saving = useRef<Promise<void> | undefined>(undefined);
  const handleMainScroll = useCallback(() => actions.current?.scroll(), []);
  const flushScrollTop = useCallback(() => actions.current?.flush(), []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (
      !el ||
      !scrollKey ||
      !ready ||
      paused ||
      typeof chrome === 'undefined' ||
      !chrome.storage?.session
    )
      return;
    let revision = 0;
    let savedFrame = 0;
    let pending: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let applied = el.scrollTop;
    let lastScroll = -Infinity;
    // Visibility can change back before the previous save, or a Space change, has settled.
    const read = () => chrome.storage.session.get(SIDEBAR_SCROLL_STORAGE_KEY);
    const latest = () => (saving.current ? saving.current.then(read) : read());

    // Only an actual change of position can be flushed. A fresh frame can be hidden
    // or receive a click before the read comes back, with a placeholder scrollTop of 0.
    const flush = () => {
      clearTimeout(timer);
      if (pending === undefined) return;
      const top = pending;
      pending = undefined;
      saving.current = latest()
        .then((res) => {
          const current =
            (res[SIDEBAR_SCROLL_STORAGE_KEY] as Record<string, number> | undefined) ?? {};
          if (current[scrollKey] === top) return;
          return chrome.storage.session.set({
            [SIDEBAR_SCROLL_STORAGE_KEY]: { ...current, [scrollKey]: top },
          });
        })
        .catch(debugWarn('scroll: save'));
    };
    const scroll = () => {
      if (el.scrollTop === applied) return;
      applied = el.scrollTop;
      revision += 1;
      lastScroll = Date.now();
      pending = Math.max(0, Math.round(applied));
      clearTimeout(timer);
      timer = setTimeout(flush, 60);
    };
    actions.current = { scroll, flush };

    const apply = (top: number) => {
      const request = ++revision;
      const target = Math.max(0, Math.round(top));
      el.scrollTop = target;
      applied = el.scrollTop;
      cancelAnimationFrame(savedFrame);
      if (Math.abs(applied - target) <= 1) return;
      // A tree that was still laying out may have clamped the scroll. Never repeat
      // the write over a new wheel movement, a different Space or another tab's update.
      savedFrame = requestAnimationFrame(() => {
        if (request !== revision || el.scrollTop !== applied) return;
        el.scrollTop = target;
        applied = el.scrollTop;
      });
    };
    const restore = () => {
      const request = ++revision;
      void latest()
        .then((res) => {
          if (request !== revision) return;
          const map = res[SIDEBAR_SCROLL_STORAGE_KEY] as Record<string, number> | undefined;
          const saved = map?.[scrollKey];
          apply(typeof saved === 'number' && Number.isFinite(saved) ? saved : 0);
        })
        .catch(debugWarn('scroll: restore'));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') restore();
      else flush();
    };
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      const change = changes[SIDEBAR_SCROLL_STORAGE_KEY];
      if (areaName !== 'session' || !change || Date.now() - lastScroll < 150) return;
      const next = (change.newValue as Record<string, number> | undefined)?.[scrollKey];
      const previous = (change.oldValue as Record<string, number> | undefined)?.[scrollKey];
      if (typeof next === 'number' && Number.isFinite(next) && previous !== next) apply(next);
    };

    restore();
    document.addEventListener('visibilitychange', onVisibilityChange);
    chrome.storage.onChanged?.addListener(onStorageChange);
    return () => {
      revision += 1;
      cancelAnimationFrame(savedFrame);
      flush();
      actions.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      chrome.storage.onChanged?.removeListener(onStorageChange);
    };
  }, [scrollRef, paused, scrollKey, ready]);

  return { handleMainScroll, flushScrollTop };
}
