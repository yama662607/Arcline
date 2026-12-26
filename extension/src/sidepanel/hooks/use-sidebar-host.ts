import { listenToHost, postToHost } from '../../shared/frame-auth';
import { FRAME_MESSAGE } from '../../core/frame-messages';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isNeutralHue } from '../../core/colors';
import { DEFAULT_SETTINGS, DOCKED_BACKGROUND_KEY } from '../../core/settings';
import { buildSpaceBackgroundCss } from '../../core/space-theme';
import type { Settings, SpaceTheme } from '../../core/types';
import {
  resolveColorScheme,
  spaceHueOf,
  useRootSpaceHue,
  useSystemDark,
} from '../../shared/appearance';
import { debugWarn } from '../../shared/debug-log';
import { FOLDER_PEEK_WIDTH } from '../components/FolderPeek';
import { POINTER_LEFT_SIDEBAR_EVENT } from './use-folder-peek';

/** Gap between the viewport and the floating overlay sidebar (`top`/`left` of `.arcline-panel`). */
const OVERLAY_STAGE_INSET_PX = 6;
/** The full-viewport stage is always far wider than the sidebar; a drag-resize step is not. */
const STAGE_MIN_EXTRA_PX = 24;
/** Space between the sidebar's right edge and a folder preview. */
const FLYOUT_GAP_PX = 12;

/** The page tells a docked sidebar its width up front, so its first paint is already right. */
function dockedWidthFromHash(): number | null {
  const match = /^#docked=(\d{3})$/.exec(window.location.hash);
  return match ? Number(match[1]) : null;
}

interface SidebarHostOptions {
  settings: Settings;
  activeTheme?: SpaceTheme;
  activeHue?: number;
  previewTheme?: SpaceTheme | null;
  drawn: boolean;
  needsStage: boolean;
  overlayLocked: boolean;
  setIsDragging: (dragging: boolean) => void;
}

export function useSidebarHost({
  settings,
  activeTheme,
  activeHue,
  previewTheme,
  drawn,
  needsStage,
  overlayLocked,
  setIsDragging,
}: SidebarHostOptions) {
  const [hostSidebarWidth, setHostSidebarWidth] = useState<number>(
    dockedWidthFromHash() ?? DEFAULT_SETTINGS.overlayWidthPx,
  );
  /** In-page sidebar beside the page (not hovering over it): flush, opaque, no gap around it. */
  const [docked, setDocked] = useState(dockedWidthFromHash() !== null);
  const [stageWidth, setStageWidth] = useState(0);
  const [hostAllowsCache, setHostAllowsCache] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const isOverlay = useMemo(
    () => new URLSearchParams(window.location.search).get('mode') === 'overlay',
    [],
  );
  const isStandaloneNativeSidePanel = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return !params.get('mode') && !params.get('windowId');
  }, []);

  const stageExpanded = isOverlay && needsStage;
  // Register live port when mounted inside the browser's native Side Panel so Ctrl+B can toggle it closed
  // and switching back to normal webpages can auto-close it. On restricted pages (brave://extensions, etc.),
  // the panel intentionally stays open when the cursor leaves because left-edge hover cannot reopen it there.
  useEffect(() => {
    if (!isStandaloneNativeSidePanel || !chrome.runtime?.connect) return;
    let port: chrome.runtime.Port | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const connect = () => {
      if (disposed || !chrome.runtime?.id) return;
      try {
        const next = chrome.runtime.connect({ name: 'arcline:native-sidepanel' });
        port = next;
        next.onMessage.addListener((msg: unknown) => {
          const data = msg as { type?: string } | undefined;
          if (port === next && data?.type === 'arcline:close-sidepanel') window.close();
        });
        // The native document can outlive the worker and lose its port without unmounting.
        next.onDisconnect.addListener(() => {
          if (disposed || port !== next) return;
          port = undefined;
          retry = setTimeout(connect, 250);
        });
        void chrome.windows
          .getCurrent()
          .then((win) => {
            if (!disposed && port === next && typeof win.id === 'number') {
              next.postMessage({ type: 'arcline:native-sidepanel-window', windowId: win.id });
            }
          })
          .catch(debugWarn('sidebar: register panel'));
      } catch {
        // The extension was invalidated while the document was still open.
      }
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      port?.disconnect();
    };
  }, [isStandaloneNativeSidePanel]);

  // Sync sidebar width CSS token with host overlay metrics
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--arcline-sidebar-w', `${hostSidebarWidth}px`);
  }, [hostSidebarWidth]);

  // The preference may be on even when a narrow window or full screen prevents docking.
  // The host knows which mode is actually on screen.
  useEffect(() => {
    if (!isOverlay) setHostSidebarWidth(settings.overlayWidthPx);
  }, [isOverlay, settings.overlayWidthPx]);

  // Keep left-edge hover overlay open while interacting with menus, modals, inline rename, or drag
  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    postToHost({ type: FRAME_MESSAGE.overlayLock, locked: overlayLocked });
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
    postToHost({ type: FRAME_MESSAGE.overlayStage, expanded: stageExpanded, pointerOutside });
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
  // The collapsed overlay cannot measure the space beside it. The host reports the width
  // that expanding it would actually give us, including on a zoomed or very narrow page.
  const peekFits = useCallback(
    () => (isOverlay ? stageWidth : window.innerWidth) >= flyoutLeft + FOLDER_PEEK_WIDTH + 8,
    [isOverlay, stageWidth, flyoutLeft],
  );

  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    const notifyEnter = () => {
      postToHost({ type: FRAME_MESSAGE.overlayEnter });
    };
    const notifyLeave = (e: PointerEvent) => {
      if (e.relatedTarget !== null) return;
      postToHost({ type: FRAME_MESSAGE.overlayLeave });
    };
    const onHostMessage = (e: MessageEvent) => {
      const msg = e.data as
        | {
            type?: string;
            sidebarWidth?: number;
            stageWidth?: number;
            docked?: boolean;
            incognito?: boolean;
          }
        | undefined;
      if (msg?.type === FRAME_MESSAGE.hostPointerOutside) {
        window.dispatchEvent(new Event(POINTER_LEFT_SIDEBAR_EVENT));
        return;
      }
      if (
        msg?.type === FRAME_MESSAGE.hostMetrics &&
        typeof msg.sidebarWidth === 'number' &&
        Number.isFinite(msg.sidebarWidth)
      ) {
        setHostSidebarWidth(Math.max(200, Math.min(600, Math.round(msg.sidebarWidth))));
        if (typeof msg.stageWidth === 'number' && Number.isFinite(msg.stageWidth))
          setStageWidth(msg.stageWidth);
        if (typeof msg.docked === 'boolean') setDocked(msg.docked);
        setHostAllowsCache(msg.incognito === false);
      }
    };
    const onDragStart = () => setIsDragging(true);
    const onDragEnd = () => setIsDragging(false);

    postToHost({ type: FRAME_MESSAGE.requestMetrics });
    document.documentElement.addEventListener('pointerenter', notifyEnter);
    document.documentElement.addEventListener('pointerdown', notifyEnter, true);
    document.documentElement.addEventListener('pointerleave', notifyLeave);
    const unsubscribe = listenToHost(onHostMessage);
    window.addEventListener('dragstart', onDragStart, true);
    window.addEventListener('dragend', onDragEnd, true);
    window.addEventListener('drop', onDragEnd, true);
    return () => {
      document.documentElement.removeEventListener('pointerenter', notifyEnter);
      document.documentElement.removeEventListener('pointerdown', notifyEnter, true);
      document.documentElement.removeEventListener('pointerleave', notifyLeave);
      unsubscribe();
      window.removeEventListener('dragstart', onDragStart, true);
      window.removeEventListener('dragend', onDragEnd, true);
      window.removeEventListener('drop', onDragEnd, true);
    };
  }, [isOverlay, setIsDragging]);
  const systemDark = useSystemDark();
  const resolvedScheme = resolveColorScheme(activeTheme?.appearance, settings.theme, systemDark);
  const spaceHue = spaceHueOf(activeTheme, activeHue);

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
    if (isOverlay && drawn && !docked && window.parent !== window) {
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
      postToHost({ type: FRAME_MESSAGE.overlayScheme, scheme: resolvedScheme, backdrop });
    }
  }, [settings.theme, drawn, activeTheme, spaceHue, isOverlay, docked, resolvedScheme]);

  useEffect(() => {
    if (
      !isOverlay ||
      !docked ||
      !settings.sidebarDocked ||
      !hostAllowsCache ||
      !drawn ||
      previewTheme ||
      chrome.extension?.inIncognitoContext !== false
    ) {
      return;
    }
    // Once the colour has stopped changing: the next page paints it before this frame is there.
    const timer = setTimeout(() => {
      if (!shellRef.current || chrome.extension?.inIncognitoContext !== false) return;
      const background = getComputedStyle(shellRef.current).backgroundImage;
      chrome.storage.local
        .set({ [DOCKED_BACKGROUND_KEY]: background })
        .catch(debugWarn('sidebar: remember docked background'));
    }, 600);
    return () => clearTimeout(timer);
  }, [
    isOverlay,
    docked,
    settings.sidebarDocked,
    hostAllowsCache,
    drawn,
    previewTheme,
    activeTheme,
    spaceHue,
    resolvedScheme,
  ]);

  useEffect(() => {
    if (!isOverlay || !drawn || window.parent === window) return;
    postToHost({ type: FRAME_MESSAGE.overlayReady });
  }, [isOverlay, drawn]);

  return {
    isOverlay,
    isStandaloneNativeSidePanel,
    docked,
    stageInset,
    stageExpanded,
    shellRef,
    hostSidebarWidth,
    setHostSidebarWidth,
    flyoutLeft,
    flyoutTop: stageInset,
    peekFits,
    resolvedScheme,
  };
}
