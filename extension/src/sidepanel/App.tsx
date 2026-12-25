import { Check, ChevronLeft, ChevronRight, Link2, Search, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isNeutralHue } from '../core/colors';
import { debugWarn } from '../core/debug-log';
import { isImeComposing } from '../core/ime';
import { DEFAULT_SETTINGS, DOCKED_BACKGROUND_KEY } from '../core/settings';
import { matchFavoriteShortcut } from '../core/shortcut-keys';
import { buildSpaceBackgroundCss, primaryHueFromTheme } from '../core/space-theme';
import type { ImportedSidebar, PinnedNode, Space, SpaceTheme } from '../core/types';
import {
  resolveColorScheme,
  spaceHueOf,
  useRootSpaceHue,
  useSystemDark,
} from '../shared/appearance';
import { useSidebarData } from '../shared/use-sidebar-data';
import { saveSettings, sendCommand, toggleFolderOpen } from './api';
import { ArchiveFan } from './components/ArchiveFan';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import { Favicon } from './components/Favicon';
import { FavoritesGrid } from './components/FavoritesGrid';
import { FOLDER_PEEK_WIDTH } from './components/FolderPeek';
import { PinnedTree } from './components/PinnedTree';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal';
import { SpaceGlyph } from './components/SpaceGlyph';
import { SpaceModal, type SpaceModalTarget } from './components/SpaceModal';
import { SpaceSwitcher } from './components/SpaceSwitcher';
import { SpaceThemeModal } from './components/SpaceThemeModal';
import { TemporaryTabs } from './components/TemporaryTabs';
import { UpdateNotice } from './components/UpdateNotice';
import { POINTER_LEFT_SIDEBAR_EVENT } from './hooks/use-folder-peek';
import { useScrollRestore } from './hooks/use-scroll-restore';
import { useSpaceSwipe } from './hooks/use-space-swipe';
import { useT } from './i18n';
import { buildSidebarMenus } from './sidebar-menus';

interface QuickSearchHit {
  key: string;
  kind: 'favorite' | 'pin' | 'tab' | 'archived';
  id: string | number;
  title: string;
  url: string;
  spaceName?: string;
  favIconUrl?: string;
}

/** Gap between the viewport and the floating overlay sidebar (`top`/`left` of `.arcline-panel`). */
const OVERLAY_STAGE_INSET_PX = 6;
/** The full-viewport stage is always far wider than the sidebar; a drag-resize step is not. */
const STAGE_MIN_EXTRA_PX = 24;
/** Space between the sidebar's right edge and a folder preview. */
const FLYOUT_GAP_PX = 12;

function collectPins(nodes: PinnedNode[], spaceName: string): QuickSearchHit[] {
  const hits: QuickSearchHit[] = [];
  for (const n of nodes) {
    if (n.kind === 'pin') {
      hits.push({
        key: `pin-${n.id}`,
        kind: 'pin',
        id: n.id,
        title: n.title,
        url: n.url,
        spaceName,
      });
    } else {
      hits.push(...collectPins(n.children, spaceName));
    }
  }
  return hits;
}

function isRestrictedTabUrl(url?: string): boolean {
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) {
    return /^https:\/\/chromewebstore\.google\.com\//i.test(url);
  }
  return !url.includes('/empty-space.html');
}

/** The page tells a docked sidebar its width up front, so its first paint is already right. */
function dockedWidthFromHash(): number | null {
  const match = /^#docked=(\d{3})$/.exec(window.location.hash);
  return match ? Number(match[1]) : null;
}

type DialogState =
  | { kind: 'space'; target: SpaceModalTarget }
  | { kind: 'theme'; space: Space }
  | { kind: 'settings'; tab: SettingsTabId };

export function App() {
  const t = useT();
  const { windowId, state, setState, settings, setSettings, archivedTabs, reload } = useSidebarData(
    { reconcileOnMount: true },
  );
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedHitIdx, setSelectedHitIdx] = useState(0);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingSpace, setRenamingSpace] = useState(false);
  // At most one centered <dialog> is open at a time.
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [previewTheme, setPreviewTheme] = useState<SpaceTheme | null>(null);
  const [archiveFanOpen, setArchiveFanOpen] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [folderPeekOpen, setFolderPeekOpen] = useState(false);
  const [hostSidebarWidth, setHostSidebarWidth] = useState<number>(
    dockedWidthFromHash() ?? DEFAULT_SETTINGS.overlayWidthPx,
  );
  /** In-page sidebar beside the page (not hovering over it): flush, opaque, no gap around it. */
  const [docked, setDocked] = useState(dockedWidthFromHash() !== null);
  const [toast, setToast] = useState<string | null>(null);
  const [spaceAnimDir, setSpaceAnimDir] = useState<'left' | 'right' | null>(null);

  const spaceModal = dialog?.kind === 'space' ? dialog.target : null;
  const themeModalSpace = dialog?.kind === 'theme' ? dialog.space : null;
  const settingsOpen = dialog?.kind === 'settings';
  const settingsTab: SettingsTabId = dialog?.kind === 'settings' ? dialog.tab : 'general';
  const openSettings = useCallback((tab: SettingsTabId) => {
    setDialog({ kind: 'settings', tab });
  }, []);
  /** Closes `kind` only if it is still the open dialog (late close callbacks must not close a newer one). */
  const closeDialog = useCallback((kind: DialogState['kind']) => {
    setDialog((current) => (current?.kind === kind ? null : current));
  }, []);

  const shellRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const spaceAnimTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const isOverlay = useMemo(
    () => new URLSearchParams(window.location.search).get('mode') === 'overlay',
    [],
  );
  const isStandaloneNativeSidePanel = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return !params.get('mode') && !params.get('windowId');
  }, []);

  const stageExpanded = Boolean(
    isOverlay && (settingsOpen || spaceModal || themeModalSpace || menu || folderPeekOpen),
  );

  // A folder preview keeps the overlay open but must not block the two-finger Space swipe.
  const gestureLocked = Boolean(
    menu ||
      spaceModal ||
      themeModalSpace ||
      settingsOpen ||
      archiveFanOpen ||
      renamingId ||
      renamingSpace ||
      isDragging ||
      searchOpen,
  );
  const overlayLocked = gestureLocked || folderPeekOpen;

  // Register live port when mounted inside the browser's native Side Panel so Ctrl+B can toggle it closed
  // and switching back to normal webpages can auto-close it. On restricted pages (brave://extensions, etc.),
  // the panel intentionally stays open when the cursor leaves because left-edge hover cannot reopen it there.
  useEffect(() => {
    if (!isStandaloneNativeSidePanel || !chrome.runtime?.connect) return;
    let port: chrome.runtime.Port | undefined;
    try {
      port = chrome.runtime.connect({ name: 'arcline:native-sidepanel' });
      port.onMessage.addListener((msg: unknown) => {
        const data = msg as { type?: string } | undefined;
        if (data?.type !== 'arcline:close-sidepanel') return;
        window.close();
      });
    } catch {
      return undefined;
    }
    return () => {
      port?.disconnect();
    };
  }, [isStandaloneNativeSidePanel]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = undefined;
      setToast(null);
    }, 1850);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (spaceAnimTimerRef.current) clearTimeout(spaceAnimTimerRef.current);
    };
  }, []);

  const scrollKey =
    windowId !== null && state.activeSpaceId ? `${windowId}:${state.activeSpaceId}` : null;

  const { handleMainScroll, flushScrollTop } = useScrollRestore({
    scrollRef: mainScrollRef,
    scrollKey,
    paused: Boolean(query.trim()),
    ready: state.spaces.length > 0,
  });

  // Sync sidebar width CSS token with host overlay metrics
  useEffect(() => {
    document.documentElement.style.setProperty('--arcline-sidebar-w', `${hostSidebarWidth}px`);
  }, [hostSidebarWidth]);

  useEffect(() => {
    setHostSidebarWidth(settings.overlayWidthPx);
  }, [settings.overlayWidthPx]);

  // Keep left-edge hover overlay open while interacting with menus, modals, inline rename, or drag
  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    window.parent.postMessage({ type: 'arcline:overlay-lock', locked: overlayLocked }, '*');
  }, [isOverlay, overlayLocked]);

  // Expand overlay iframe transparently to full viewport when centered modals or overflowing menus open
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!isOverlay) return;
    const track = (e: PointerEvent) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', track, { passive: true });
    return () => window.removeEventListener('pointermove', track);
  }, [isOverlay]);
  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    // On collapse, tell the host whether the pointer is off the sidebar: the stage was covering the
    // page, so only this frame knows where the pointer is.
    const point = lastPointerRef.current;
    const shell = shellRef.current?.getBoundingClientRect();
    const pointerOutside = Boolean(
      !stageExpanded &&
        point &&
        shell &&
        (point.x < shell.left ||
          point.x > shell.right ||
          point.y < shell.top ||
          point.y > shell.bottom),
    );
    window.parent.postMessage(
      { type: 'arcline:overlay-stage', expanded: stageExpanded, pointerOutside },
      '*',
    );
  }, [isOverlay, stageExpanded]);

  // Pin the shell to the sidebar frame exactly while the iframe is actually full-viewport. The host
  // resizes the iframe after our request; deciding from the iframe's own size inside `resize` (which
  // runs in the same rendering update as the new size) keeps the shell from spreading across the page
  // or shifting 6px for a frame on expand and collapse. A host-metrics round trip arrives too late on
  // 120Hz displays.
  const stageRequestedRef = useRef(stageExpanded);
  stageRequestedRef.current = stageExpanded;
  const sidebarWidthRef = useRef(hostSidebarWidth);
  sidebarWidthRef.current = hostSidebarWidth;
  const syncStageLayout = useCallback(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const iframeIsWide = window.innerWidth > sidebarWidthRef.current + STAGE_MIN_EXTRA_PX;
    const wasExpanded = shell.dataset.stageExpanded === 'true';
    const expanded = isOverlay && iframeIsWide && (stageRequestedRef.current || wasExpanded);
    shell.dataset.stageExpanded = expanded ? 'true' : 'false';
  }, [isOverlay]);
  useLayoutEffect(syncStageLayout);
  useEffect(() => {
    window.addEventListener('resize', syncStageLayout);
    return () => window.removeEventListener('resize', syncStageLayout);
  }, [syncStageLayout]);

  const stageInset = isOverlay && !docked ? OVERLAY_STAGE_INSET_PX : 0;
  const flyoutLeft = stageInset + hostSidebarWidth + FLYOUT_GAP_PX;
  // The overlay stage spans the page; the browser's Side Panel is only as wide as itself, so a
  // preview beside the sidebar would be cut off there.
  const peekFits = useCallback(
    () => isOverlay || window.innerWidth >= flyoutLeft + FOLDER_PEEK_WIDTH + 8,
    [isOverlay, flyoutLeft],
  );

  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    const notifyEnter = () => {
      window.parent.postMessage({ type: 'arcline:overlay-enter' }, '*');
    };
    const notifyLeave = (e: PointerEvent) => {
      if (e.relatedTarget !== null) return;
      window.parent.postMessage({ type: 'arcline:overlay-leave' }, '*');
    };
    const onHostMessage = (e: MessageEvent) => {
      if (!e.isTrusted || e.source !== window.parent) return;
      const msg = e.data as { type?: string; sidebarWidth?: number; docked?: boolean } | undefined;
      if (msg?.type === 'arcline:host-pointer-outside') {
        window.dispatchEvent(new Event(POINTER_LEFT_SIDEBAR_EVENT));
        return;
      }
      if (
        msg?.type === 'arcline:host-metrics' &&
        typeof msg.sidebarWidth === 'number' &&
        Number.isFinite(msg.sidebarWidth)
      ) {
        setHostSidebarWidth(Math.max(200, Math.min(600, Math.round(msg.sidebarWidth))));
        setDocked(msg.docked === true);
      }
    };
    const onDragStart = () => setIsDragging(true);
    const onDragEnd = () => setIsDragging(false);

    window.parent.postMessage({ type: 'arcline:request-metrics' }, '*');
    document.documentElement.addEventListener('pointerenter', notifyEnter);
    document.documentElement.addEventListener('pointerdown', notifyEnter, true);
    document.documentElement.addEventListener('pointerleave', notifyLeave);
    window.addEventListener('message', onHostMessage);
    window.addEventListener('dragstart', onDragStart, true);
    window.addEventListener('dragend', onDragEnd, true);
    window.addEventListener('drop', onDragEnd, true);
    return () => {
      document.documentElement.removeEventListener('pointerenter', notifyEnter);
      document.documentElement.removeEventListener('pointerdown', notifyEnter, true);
      document.documentElement.removeEventListener('pointerleave', notifyLeave);
      window.removeEventListener('message', onHostMessage);
      window.removeEventListener('dragstart', onDragStart, true);
      window.removeEventListener('dragend', onDragEnd, true);
      window.removeEventListener('drop', onDragEnd, true);
    };
  }, [isOverlay]);

  const activeSpaceIndex = useMemo(() => {
    const idx = state.spaces.findIndex((s) => s.id === state.activeSpaceId);
    return Math.max(idx, 0);
  }, [state.spaces, state.activeSpaceId]);

  const activeSpace: Space | undefined = state.spaces[activeSpaceIndex] ?? state.spaces[0];

  const activeTheme = previewTheme ?? activeSpace?.theme;
  const systemDark = useSystemDark();
  const resolvedScheme = resolveColorScheme(activeTheme?.appearance, settings.theme, systemDark);
  const spaceHue = spaceHueOf(activeTheme, activeSpace?.hue);

  // Sync space hue (including neutral charcoal) to :root
  useRootSpaceHue(spaceHue);

  useEffect(() => {
    if (activeTheme?.appearance === 'light' || activeTheme?.appearance === 'dark') {
      document.documentElement.setAttribute('data-theme', activeTheme.appearance);
    } else if (settings.theme === 'system') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', settings.theme);
    }
    // Docked, on every page unasked: posting colours or scheme would let the page fingerprint them.
    if (isOverlay && !docked && window.parent !== window) {
      const hue = spaceHue;
      const backdrop = activeTheme
        ? buildSpaceBackgroundCss(activeTheme, resolvedScheme, true)
        : isNeutralHue(hue)
          ? resolvedScheme === 'dark'
            ? 'rgba(30, 30, 31, 0.94)'
            : 'rgba(232, 232, 235, 0.94)'
          : resolvedScheme === 'dark'
            ? `linear-gradient(175deg, oklch(0.205 0.028 ${hue} / 0.94), oklch(0.185 0.024 ${hue + 38} / 0.94))`
            : `linear-gradient(175deg, oklch(0.84 0.036 ${hue} / 0.94), oklch(0.79 0.044 ${hue + 52} / 0.94))`;
      window.parent.postMessage(
        { type: 'arcline:overlay-scheme', scheme: resolvedScheme, backdrop },
        '*',
      );
    }
  }, [settings.theme, activeTheme, spaceHue, isOverlay, docked, resolvedScheme]);

  const drawn = activeSpace !== undefined;
  useEffect(() => {
    if (!isOverlay || !docked || !drawn || previewTheme || chrome.extension?.inIncognitoContext) {
      return;
    }
    // Once the colour has stopped changing: the next page paints it before this frame is there.
    const timer = setTimeout(() => {
      if (!shellRef.current) return;
      const background = getComputedStyle(shellRef.current).backgroundImage;
      chrome.storage.local
        .set({ [DOCKED_BACKGROUND_KEY]: background })
        .catch(debugWarn('sidebar: remember docked background'));
    }, 600);
    return () => clearTimeout(timer);
  }, [isOverlay, docked, drawn, previewTheme, activeTheme, spaceHue, resolvedScheme]);

  useEffect(() => {
    if (!isOverlay || !drawn || window.parent === window) return;
    window.parent.postMessage({ type: 'arcline:overlay-ready' }, '*');
  }, [isOverlay, drawn]);

  const runCmd = useCallback(
    async <T = unknown>(cmd: Parameters<typeof sendCommand>[0]): Promise<T> => {
      const result = await sendCommand<T>(cmd);
      await reload();
      return result;
    },
    [windowId, reload],
  );

  const triggerSpaceSlide = useCallback((dir: 'left' | 'right') => {
    setSpaceAnimDir(dir);
    if (spaceAnimTimerRef.current) clearTimeout(spaceAnimTimerRef.current);
    spaceAnimTimerRef.current = setTimeout(() => {
      spaceAnimTimerRef.current = undefined;
      setSpaceAnimDir(null);
    }, 240);
  }, []);

  const switchToSpace = useCallback(
    (targetSpaceId: string) => {
      if (windowId === null || !activeSpace || targetSpaceId === activeSpace.id) return;
      const targetIdx = state.spaces.findIndex((s) => s.id === targetSpaceId);
      const targetSpace = state.spaces[targetIdx];
      if (targetIdx >= 0 && targetIdx !== activeSpaceIndex) {
        triggerSpaceSlide(targetIdx > activeSpaceIndex ? 'right' : 'left');
      }
      setRenamingSpace(false);
      if (targetSpace) {
        const destTabId = targetSpace.lastActiveTabId ?? targetSpace.tabIds.at(-1);
        const targetTab = destTabId !== undefined ? state.tabs.get(destTabId) : undefined;
        const activeTabObj =
          state.activeTabId !== undefined ? state.tabs.get(state.activeTabId) : undefined;
        const effectiveUrl =
          targetTab?.url ?? (!settings.openEmptySpacePage ? activeTabObj?.url : undefined);

        // When swiping/switching from the floating overlay into a Space whose active tab is a
        // restricted page (e.g. brave://extensions), open the native Side Panel synchronously
        // within the wheel/click gesture so the sidebar remains seamlessly visible!
        if (isOverlay && isRestrictedTabUrl(effectiveUrl)) {
          chrome.sidePanel?.open?.({ windowId }).catch(debugWarn('sidebar: sidePanel.open'));
        }

        const hasRealTabs =
          (targetTab !== undefined && !targetTab.url.includes('/empty-space.html')) ||
          targetSpace.tabIds.some((tid) => {
            const tabEntry = state.tabs.get(tid);
            return tabEntry !== undefined && !tabEntry.url.includes('/empty-space.html');
          });
        if (!hasRealTabs) {
          showToast(
            settings.openEmptySpacePage
              ? t('sidebar.toast.switchedColorPage', { name: targetSpace.name })
              : t('sidebar.toast.switchedNoTabs', { name: targetSpace.name }),
          );
        }
      }
      void runCmd({
        type: 'switchSpace',
        windowId,
        spaceId: targetSpaceId,
        keepOverlayOpen: isOverlay || isStandaloneNativeSidePanel,
      });
    },
    [
      windowId,
      activeSpace,
      state.spaces,
      state.tabs,
      state.activeTabId,
      activeSpaceIndex,
      settings.openEmptySpacePage,
      isOverlay,
      isStandaloneNativeSidePanel,
      triggerSpaceSlide,
      showToast,
      runCmd,
      t,
    ],
  );

  // Two-finger horizontal trackpad Space swipe
  const swipe = useSpaceSwipe({
    spaces: state.spaces,
    activeIndex: activeSpaceIndex,
    locked: gestureLocked,
    enabled: settings.swipeToSwitchSpace,
    switchToSpace,
    shellRef,
    fallbackWidth: hostSidebarWidth,
  });

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: QuickSearchHit[] = [];
    for (const fav of state.favorites) {
      if (fav.title.toLowerCase().includes(q) || fav.url.toLowerCase().includes(q)) {
        hits.push({
          key: `fav-${fav.id}`,
          kind: 'favorite',
          id: fav.id,
          title: fav.title,
          url: fav.url,
          spaceName: 'Favorite',
        });
      }
    }
    for (const space of state.spaces) {
      for (const pin of collectPins(space.pinned, space.name)) {
        if (pin.title.toLowerCase().includes(q) || pin.url.toLowerCase().includes(q)) {
          hits.push(pin);
        }
      }
      for (const tid of space.tabIds) {
        const tab = state.tabs.get(tid);
        if (tab && (tab.title.toLowerCase().includes(q) || tab.url.toLowerCase().includes(q))) {
          hits.push({
            key: `tab-${tab.id}`,
            kind: 'tab',
            id: tab.id,
            title: tab.title,
            url: tab.url,
            spaceName: `${space.name} (Open)`,
            favIconUrl: tab.favIconUrl,
          });
        }
      }
    }
    for (const entry of archivedTabs) {
      if (entry.title.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q)) {
        hits.push({
          key: `arc-${entry.id}`,
          kind: 'archived',
          id: entry.id,
          title: entry.title,
          url: entry.url,
          spaceName: 'Archive',
        });
      }
    }
    return hits.slice(0, 30);
  }, [query, state.favorites, state.spaces, state.tabs, archivedTabs]);

  const openRestrictedSidePanelIfNeeded = useCallback(
    (url?: string) => {
      if (!isOverlay || windowId === null || !isRestrictedTabUrl(url)) return;
      chrome.runtime
        ?.sendMessage?.({ arclineSetSidePanelMode: 'auto-fallback' })
        .catch(debugWarn('sidebar: set side panel mode'));
      chrome.sidePanel?.open?.({ windowId }).catch(debugWarn('sidebar: sidePanel.open'));
      window.parent.postMessage({ type: 'arcline:overlay-close' }, '*');
    },
    [isOverlay, windowId],
  );

  const handleToggleSidebarMode = useCallback(() => {
    if (windowId === null) return;
    if (isOverlay) {
      void saveSettings({ ...settings, sidebarDocked: !settings.sidebarDocked });
      return;
    }
    // Brave collapses the native side panel. Leave the document painted until that finishes.
    chrome.runtime
      ?.sendMessage?.({ arclineCloseNativeSidePanel: true })
      .catch(debugWarn('sidebar: close side panel'));
  }, [isOverlay, settings, windowId]);

  const activateTabWithFallback = useCallback(
    (tabId: number, url?: string) => {
      if (windowId === null) return;
      openRestrictedSidePanelIfNeeded(url);
      void runCmd({ type: 'activateTab', windowId, tabId });
    },
    [windowId, openRestrictedSidePanelIfNeeded, runCmd],
  );

  const openSearchHit = useCallback(
    (hit: QuickSearchHit) => {
      if (windowId === null || !activeSpace) return;
      openRestrictedSidePanelIfNeeded(hit.url);
      if (hit.kind === 'favorite') {
        void runCmd({ type: 'openFavorite', windowId, favoriteId: String(hit.id) });
      } else if (hit.kind === 'pin') {
        void runCmd({ type: 'openPin', windowId, pinId: String(hit.id) });
      } else if (hit.kind === 'archived') {
        void runCmd({
          type: 'restoreArchived',
          windowId,
          spaceId: activeSpace.id,
          archiveId: String(hit.id),
        });
      } else {
        activateTabWithFallback(Number(hit.id), hit.url);
      }
      setQuery('');
      setSearchOpen(false);
    },
    [windowId, activeSpace, openRestrictedSidePanelIfNeeded, runCmd, activateTabWithFallback],
  );

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (!settingsOpen && windowId !== null) {
        const matchedUrl = matchFavoriteShortcut(e, settings.favoriteShortcuts);
        if (matchedUrl) {
          e.preventDefault();
          void sendCommand({ type: 'openFavoriteByUrl', windowId, url: matchedUrl });
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      } else if (e.key === 'Escape' && (query || searchOpen)) {
        setQuery('');
        setSearchOpen(false);
        searchInputRef.current?.blur();
      } else if (e.key === 'Escape' && isOverlay && !overlayLocked && window.parent !== window) {
        window.parent.postMessage({ type: 'arcline:overlay-close' }, '*');
      } else if (e.key === 'Escape' && isStandaloneNativeSidePanel && !overlayLocked) {
        void sendCommand({ type: 'closeNativeSidePanel' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    query,
    searchOpen,
    isOverlay,
    isStandaloneNativeSidePanel,
    overlayLocked,
    settingsOpen,
    windowId,
    settings.favoriteShortcuts,
  ]);

  if (windowId === null || !activeSpace) {
    return (
      <div
        className="flex h-full items-center justify-center text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        Loading Arcline...
      </div>
    );
  }

  const menus = buildSidebarMenus({
    isOverlay,
    stageInset,
    stageExpanded,
    showToast,
    t,
    runCmd,
    windowId,
    state,
    activeSpace,
    setMenu,
    setRenamingId,
    setDialog,
    setState,
    setRenamingSpace,
    openSettings,
  });
  const {
    handleModalDismiss,
    handleDropOnFavorites,
    handleDropOnPinnedParent,
    handleDropOnTemporary,
    handleDropOnSpace,
    openFavoriteMenu,
    openPinMenu,
    openFolderMenu,
    openTabMenu,
    openSpaceMenu,
    openBlankAreaMenu,
  } = menus;

  const activeTab = state.activeTabId !== undefined ? state.tabs.get(state.activeTabId) : undefined;
  let activeHostLabel = '';
  if (activeTab?.url) {
    try {
      const parsed = new URL(activeTab.url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        activeHostLabel = parsed.hostname.replace(/^www\./, '');
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  const customBackground = activeTheme
    ? buildSpaceBackgroundCss(activeTheme, resolvedScheme, isOverlay && !docked)
    : undefined;
  const grainOpacity = activeTheme ? Math.min(0.32, (activeTheme.grain / 100) * 0.28) : 0;

  const swipeTargetSpace =
    swipe.dragging && swipe.direction !== 0
      ? state.spaces[activeSpaceIndex + swipe.direction]
      : undefined;

  return (
    <div
      ref={shellRef}
      className="arcline-shell flex h-full flex-col"
      data-arcline-ready="true"
      data-arcline-mode={isOverlay ? (docked ? 'docked' : 'overlay') : 'sidepanel'}
      data-active-space={activeSpace.name}
      style={customBackground ? { backgroundImage: customBackground } : undefined}
    >
      {grainOpacity > 0.01 && (
        <div aria-hidden="true" className="arcline-grain-layer" style={{ opacity: grainOpacity }} />
      )}

      {/* Viewport-Safe Centered Space Swipe Preview Pill (never overflows sidebar, follows Light/Dark mode) */}
      {swipeTargetSpace && Math.abs(swipe.offset) > 10 && (
        <div
          aria-hidden="true"
          data-swipe-preview-pill="true"
          className="arcline-swipe-pill"
          style={{
            opacity: Math.min(1, Math.abs(swipe.progress) * 3.4),
          }}
        >
          {swipe.direction < 0 && <ChevronLeft size={12} className="shrink-0 opacity-70" />}
          <SpaceGlyph icon={swipeTargetSpace.icon} size={12} />
          <span className="truncate">{swipeTargetSpace.name}</span>
          {swipe.direction > 0 && <ChevronRight size={12} className="shrink-0 opacity-70" />}
        </div>
      )}

      {/* Optional Top URL / Quick-Search Pill Bar (hidden by default; shown when enabled in Settings or triggered via ⌘K) */}
      {settings.showTopBar || searchOpen || query ? (
        <header className="flex shrink-0 items-center px-3 pt-2.5 pb-1.5">
          <div
            className="flex h-[34px] flex-1 items-center gap-1.5 rounded-[10px] px-2.5 transition-[background-color,box-shadow] duration-150"
            style={{
              backgroundColor: searchOpen ? 'var(--pill)' : 'var(--urlbar)',
              boxShadow: 'var(--pill-shadow)',
            }}
          >
            <Search
              size={13}
              className="shrink-0"
              style={{ color: 'var(--ink-muted)', opacity: searchOpen ? 0.9 : 0.7 }}
            />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => {
                if (!query) setSearchOpen(false);
              }}
              onChange={(e) => {
                setSearchOpen(true);
                setQuery(e.target.value);
                setSelectedHitIdx(0);
              }}
              onKeyDown={(e) => {
                if (!searchResults.length || isImeComposing(e)) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedHitIdx((i) => (i + 1) % searchResults.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedHitIdx((i) => (i - 1 + searchResults.length) % searchResults.length);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const hit = searchResults[selectedHitIdx];
                  if (hit) openSearchHit(hit);
                }
              }}
              placeholder={activeHostLabel || t('sidebar.search.placeholder')}
              aria-label={t('sidebar.search.label')}
              className="w-full border-0 bg-transparent text-[13px] outline-none placeholder:text-[var(--ink-muted)]"
            />
            {query ? (
              <button
                type="button"
                aria-label={t('sidebar.search.clear')}
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md hover:bg-[var(--hover)] cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
              >
                <X size={12} />
              </button>
            ) : (
              activeTab?.url &&
              /^https?:\/\//i.test(activeTab.url) && (
                <button
                  type="button"
                  title={t('sidebar.search.copyCurrentUrl')}
                  aria-label={t('sidebar.search.copyCurrentUrl')}
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(activeTab.url)
                      .then(() => {
                        setCopiedUrl(true);
                        showToast(t('common.toast.urlCopied'));
                        setTimeout(() => setCopiedUrl(false), 1400);
                      })
                      .catch(debugWarn('sidebar: clipboard.writeText'));
                  }}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-all hover:bg-[var(--hover)] active:scale-90 cursor-pointer"
                  style={{ color: copiedUrl ? 'var(--accent)' : 'var(--ink-muted)' }}
                >
                  {copiedUrl ? <Check size={13} /> : <Link2 size={13} />}
                </button>
              )
            )}
          </div>
        </header>
      ) : (
        <div aria-hidden="true" className="h-2 shrink-0" />
      )}

      {/* Global Favorites Grid — authentic 4-column Arc tiles */}
      <FavoritesGrid
        favorites={state.favorites}
        tabs={state.tabs}
        activeTabId={state.activeTabId}
        onOpen={(favoriteId) => {
          const fav = state.favorites.find((f) => f.id === favoriteId);
          const live = fav?.tabId !== undefined ? state.tabs.get(fav.tabId) : undefined;
          openRestrictedSidePanelIfNeeded(live?.url ?? fav?.url);
          void runCmd({ type: 'openFavorite', windowId, favoriteId });
        }}
        onUnload={(favoriteId) => void runCmd({ type: 'unloadFavorite', windowId, favoriteId })}
        onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
        onAddActiveTab={() => {
          if (state.activeTabId !== undefined) {
            void runCmd({ type: 'addFavorite', windowId, tabId: state.activeTabId });
            showToast(t('common.toast.addedToFavorites'));
          }
        }}
        onDropPayload={handleDropOnFavorites}
        onContextMenu={openFavoriteMenu}
        onGestureLock={setIsDragging}
      />

      {/* Main scrollable area with Space swipe stage + empty-area context menu */}
      <main
        ref={mainScrollRef}
        className="arcline-scroll relative flex min-h-0 flex-1 flex-col"
        onScroll={handleMainScroll}
        onPointerDown={flushScrollTop}
        onContextMenu={openBlankAreaMenu}
      >
        {query.trim() ? (
          <section aria-label={t('sidebar.search.results')} className="px-2 py-1">
            {searchResults.length === 0 ? (
              <p className="py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {t('sidebar.search.noResults')}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {searchResults.map((hit, idx) => (
                  <li key={hit.key}>
                    <button
                      type="button"
                      onClick={() => openSearchHit(hit)}
                      onMouseEnter={() => setSelectedHitIdx(idx)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer"
                      style={{
                        backgroundColor: idx === selectedHitIdx ? 'var(--bg-hover)' : undefined,
                      }}
                    >
                      <Favicon
                        url={hit.url}
                        favIconUrl={hit.favIconUrl}
                        title={hit.title}
                        size={15}
                      />
                      <span className="min-w-0 flex-1 truncate text-[12.5px]">{hit.title}</span>
                      {hit.spaceName && (
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {hit.spaceName}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <div
            className={`arcline-space-stage flex flex-1 flex-col ${
              spaceAnimDir === 'right'
                ? 'arcline-space-enter-right'
                : spaceAnimDir === 'left'
                  ? 'arcline-space-enter-left'
                  : ''
            }`}
            style={{
              transform:
                swipe.offset !== 0 ? `translate3d(${Math.round(swipe.offset)}px, 0, 0)` : undefined,
              opacity: swipe.dragging ? Math.max(0.72, 1 - Math.abs(swipe.progress) * 0.45) : 1,
              transition: swipe.dragging
                ? 'none'
                : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 160ms ease',
            }}
          >
            <PinnedTree
              spaceId={activeSpace.id}
              spaceName={activeSpace.name}
              spaceIcon={activeSpace.icon}
              nodes={activeSpace.pinned}
              tabs={state.tabs}
              activeTabId={state.activeTabId}
              openFolders={state.openFolders}
              showOpenInCollapsedFolders={settings.showOpenInCollapsedFolders}
              renamingId={renamingId}
              renamingSpace={renamingSpace}
              onStartRenameSpace={() => setRenamingSpace(true)}
              onFinishRenameSpace={(nextName) => {
                setRenamingSpace(false);
                if (nextName?.trim() && nextName.trim() !== activeSpace.name) {
                  void runCmd({
                    type: 'updateSpace',
                    spaceId: activeSpace.id,
                    name: nextName.trim(),
                  });
                  showToast(t('sidebar.toast.spaceRenamed', { name: nextName.trim() }));
                }
              }}
              onOpenIconPicker={() =>
                setDialog({
                  kind: 'space',
                  target: {
                    mode: 'edit',
                    spaceId: activeSpace.id,
                    initialName: activeSpace.name,
                    initialHue: activeSpace.hue,
                    initialIcon: activeSpace.icon,
                    initialFocus: 'icon',
                  },
                })
              }
              onSpaceHeaderContextMenu={(e) => openSpaceMenu(e, activeSpace)}
              onFinishRename={(id, nextTitle) => {
                setRenamingId(null);
                if (nextTitle?.trim()) {
                  void runCmd({ type: 'renameBookmark', id, title: nextTitle.trim() });
                }
              }}
              onToggleFolder={(folderId) => {
                // Optimistic folder toggle for 0ms latency
                setState((prev) => {
                  const next = new Set(prev.openFolders);
                  if (next.has(folderId)) next.delete(folderId);
                  else next.add(folderId);
                  return { ...prev, openFolders: next };
                });
                void toggleFolderOpen(folderId);
              }}
              onOpenPin={(pinId) => {
                const findPinUrl = (nodes: PinnedNode[]): string | undefined => {
                  for (const n of nodes) {
                    if (n.kind === 'pin' && n.id === pinId) {
                      const live = n.tabId !== undefined ? state.tabs.get(n.tabId) : undefined;
                      return live?.url ?? n.url;
                    }
                    if (n.kind === 'folder') {
                      const hit = findPinUrl(n.children);
                      if (hit) return hit;
                    }
                  }
                  return undefined;
                };
                openRestrictedSidePanelIfNeeded(findPinUrl(activeSpace.pinned));
                void runCmd({ type: 'openPin', windowId, pinId });
              }}
              onUnloadPin={(pinId) => void runCmd({ type: 'unloadPin', windowId, pinId })}
              onUnpin={(pinId) => {
                void runCmd({ type: 'deleteBookmark', windowId, id: pinId });
                showToast(t('common.toast.unpinned'));
              }}
              onResetPin={(pinId) => {
                void runCmd({ type: 'resetPin', windowId, pinId });
                showToast(t('sidebar.toast.pinReset'));
              }}
              onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
              onCreateFolder={(parentId) =>
                void runCmd({ type: 'createFolder', parentId, title: 'New Folder' }).then((id) => {
                  if (typeof id === 'string') setRenamingId(id);
                })
              }
              onOpenTheme={() => setDialog({ kind: 'theme', space: activeSpace })}
              onPinActiveTab={(parentId) => {
                if (state.activeTabId !== undefined) {
                  void runCmd({
                    type: 'pinTab',
                    windowId,
                    tabId: state.activeTabId,
                    parentId,
                  });
                  showToast(t('common.toast.pinned'));
                }
              }}
              onDropOnParent={handleDropOnPinnedParent}
              onPinContextMenu={openPinMenu}
              onFolderContextMenu={openFolderMenu}
              flyoutLeft={flyoutLeft}
              flyoutTop={stageInset}
              onPeekActive={setFolderPeekOpen}
              peekDisabled={Boolean(
                menu ||
                  settingsOpen ||
                  spaceModal ||
                  themeModalSpace ||
                  swipe.dragging ||
                  isDragging,
              )}
              peekFits={peekFits}
            />

            <TemporaryTabs
              spaceId={activeSpace.id}
              tabIds={activeSpace.tabIds}
              tabs={state.tabs}
              activeTabId={state.activeTabId}
              onActivate={activateTabWithFallback}
              onClose={(tabId) => void runCmd({ type: 'closeTab', windowId, tabId })}
              onPin={(tabId) => {
                void runCmd({ type: 'pinTab', windowId, tabId, parentId: activeSpace.id });
                showToast(t('common.toast.pinned'));
              }}
              onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
              onNewTab={() => void runCmd({ type: 'openTab', windowId, spaceId: activeSpace.id })}
              onClearAll={() => {
                const count = activeSpace.tabIds.length;
                void runCmd({ type: 'clearSpaceTabs', windowId, spaceId: activeSpace.id });
                if (count > 0)
                  showToast(
                    t(
                      count === 1
                        ? 'sidebar.toast.closedTempTabsOne'
                        : 'sidebar.toast.closedTempTabsOther',
                      { count },
                    ),
                  );
              }}
              onDropPayload={handleDropOnTemporary}
              onContextMenu={openTabMenu}
            />
          </div>
        )}
      </main>

      <UpdateNotice
        picturesOn={settings.switcherPreviews}
        onTurnOffPictures={() => {
          const next = { ...settings, switcherPreviews: false };
          setSettings(next);
          void saveSettings(next);
        }}
      />

      {/* Non-intrusive Action Confirmation Toast */}
      {toast && (
        <output aria-live="polite" className="arcline-toast">
          <Check size={12} style={{ color: 'var(--accent)' }} />
          <span className="truncate">{toast}</span>
        </output>
      )}

      {/* Arc-style Archive Fan popover rising above the bottom-left Archive button */}
      <ArchiveFan
        open={archiveFanOpen}
        archivedTabs={archivedTabs}
        onClose={() => setArchiveFanOpen(false)}
        onRestore={(archiveId) => {
          void runCmd({ type: 'restoreArchived', windowId, spaceId: activeSpace.id, archiveId });
          showToast(t('sidebar.toast.archiveRestored'));
        }}
        onRemove={(archiveId) => void runCmd({ type: 'removeArchived', archiveId })}
        onOpenAll={() => {
          openSettings('archive');
        }}
      />

      {/* Bottom Arc-style Space Switcher */}
      <SpaceSwitcher
        spaces={state.spaces}
        activeSpaceId={activeSpace.id}
        docked={!isOverlay || settings.sidebarDocked}
        archiveFanOpen={archiveFanOpen}
        archivedCount={archivedTabs.length}
        onSelect={switchToSpace}
        onCreate={() => setDialog({ kind: 'space', target: { mode: 'create' } })}
        onToggleArchiveFan={() => setArchiveFanOpen((prev) => !prev)}
        onToggleSidebarMode={handleToggleSidebarMode}
        onOpenSettings={() => {
          setArchiveFanOpen(false);
          openSettings('general');
        }}
        onMoveSpace={(spaceId, index) => void runCmd({ type: 'moveSpace', spaceId, index })}
        onDropOnSpace={handleDropOnSpace}
        onSpaceContextMenu={openSpaceMenu}
      />

      {/* Native Popover Context Menu (overflows sidebar freely in overlay stage mode) */}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />

      {/* Native <dialog> Modals (centered in full browser window in overlay mode) */}
      <SpaceModal
        target={spaceModal}
        sidebarWidthPx={hostSidebarWidth}
        onClose={(meta) => {
          closeDialog('space');
          handleModalDismiss(meta);
        }}
        onSubmit={({ name, hue, icon }) => {
          if (spaceModal?.mode === 'edit' && spaceModal.spaceId) {
            void runCmd({ type: 'updateSpace', spaceId: spaceModal.spaceId, name, hue, icon });
            showToast(t('sidebar.toast.spaceUpdated', { name }));
          } else {
            void runCmd({
              type: 'createSpace',
              windowId,
              name,
              hue,
              icon: icon || undefined,
            });
            showToast(t('sidebar.toast.spaceCreated', { name }));
          }
        }}
      />

      <SpaceThemeModal
        space={themeModalSpace}
        sidebarWidthPx={hostSidebarWidth}
        onPreview={setPreviewTheme}
        onClose={(meta) => {
          closeDialog('theme');
          handleModalDismiss(meta);
        }}
        onSave={(spaceId, theme) => {
          void runCmd({
            type: 'updateSpace',
            spaceId,
            hue: primaryHueFromTheme(theme),
            theme,
          });
          showToast(t('sidebar.toast.themeApplied'));
        }}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        archivedTabs={archivedTabs}
        sidebarState={state}
        sidebarWidthPx={hostSidebarWidth}
        onClose={(meta) => {
          closeDialog('settings');
          handleModalDismiss(meta);
        }}
        onUpdateSettings={(next) => {
          setSettings(next);
          void saveSettings(next);
        }}
        onRestoreArchived={(archiveId) => {
          void runCmd({ type: 'restoreArchived', windowId, spaceId: activeSpace.id, archiveId });
          showToast(t('sidebar.toast.archiveRestored'));
        }}
        onRemoveArchived={(archiveId) => void runCmd({ type: 'removeArchived', archiveId })}
        onClearArchive={() => {
          void runCmd({ type: 'clearArchive' });
          showToast(t('sidebar.toast.archiveCleared'));
        }}
        onConfirmImport={async (data: ImportedSidebar) => {
          await runCmd({ type: 'importArc', windowId, data });
          showToast(t('sidebar.toast.arcImported'));
        }}
      />
    </div>
  );
}
