import { type RefObject, useCallback, useEffect, useRef } from 'react';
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
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scrollRestoringRef = useRef(false);
  const lastUserScrollAtRef = useRef(0);

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    };
  }, []);

  const persistScrollTop = useCallback((key: string, top: number) => {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
    const clamped = Math.max(0, Math.round(top));
    void chrome.storage.session
      .get(SIDEBAR_SCROLL_STORAGE_KEY)
      .then((res) => {
        const current =
          (res[SIDEBAR_SCROLL_STORAGE_KEY] as Record<string, number> | undefined) ?? {};
        if (current[key] === clamped) return;
        return chrome.storage.session.set({
          [SIDEBAR_SCROLL_STORAGE_KEY]: { ...current, [key]: clamped },
        });
      })
      .catch(debugWarn('scroll: save'));
  }, []);

  const applyRestoredScrollTop = useCallback(
    (top: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.round(top));
      if (Math.abs(el.scrollTop - clamped) <= 1) return;
      scrollRestoringRef.current = true;
      el.scrollTop = clamped;
      requestAnimationFrame(() => {
        if (scrollRef.current && Math.abs(scrollRef.current.scrollTop - clamped) > 1) {
          scrollRef.current.scrollTop = clamped;
        }
        scrollRestoringRef.current = false;
      });
    },
    [scrollRef],
  );

  const flushScrollTop = useCallback(() => {
    if (!scrollKey || !scrollRef.current || paused) return;
    if (scrollSaveTimerRef.current) {
      clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = undefined;
    }
    persistScrollTop(scrollKey, scrollRef.current.scrollTop);
  }, [persistScrollTop, paused, scrollKey, scrollRef]);

  const handleMainScroll = useCallback(() => {
    if (scrollRestoringRef.current || !scrollKey || !scrollRef.current || paused) return;
    lastUserScrollAtRef.current = Date.now();
    const top = scrollRef.current.scrollTop;
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      scrollSaveTimerRef.current = undefined;
      persistScrollTop(scrollKey, top);
    }, 60);
  }, [persistScrollTop, paused, scrollKey, scrollRef]);

  // Restore saved scroll position per (windowId, spaceId) on mount, space switch, and tab return
  useEffect(() => {
    if (!scrollKey || !ready || paused) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return;
    let active = true;
    const restoreFromSession = () => {
      void chrome.storage.session
        .get(SIDEBAR_SCROLL_STORAGE_KEY)
        .then((res) => {
          if (!active) return;
          const map = res[SIDEBAR_SCROLL_STORAGE_KEY] as Record<string, number> | undefined;
          const saved = map?.[scrollKey];
          if (typeof saved === 'number' && Number.isFinite(saved)) {
            applyRestoredScrollTop(saved);
          }
        })
        .catch(debugWarn('scroll: restore'));
    };

    restoreFromSession();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        restoreFromSession();
      } else {
        flushScrollTop();
      }
    };
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'session' || !(SIDEBAR_SCROLL_STORAGE_KEY in changes)) return;
      if (Date.now() - lastUserScrollAtRef.current < 150) return;
      const map = changes[SIDEBAR_SCROLL_STORAGE_KEY]?.newValue as
        | Record<string, number>
        | undefined;
      const nextTop = map?.[scrollKey];
      if (typeof nextTop === 'number' && Number.isFinite(nextTop)) {
        applyRestoredScrollTop(nextTop);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    chrome.storage.onChanged?.addListener(onStorageChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      chrome.storage.onChanged?.removeListener(onStorageChange);
    };
  }, [applyRestoredScrollTop, flushScrollTop, paused, scrollKey, ready]);

  return { handleMainScroll, flushScrollTop };
}
