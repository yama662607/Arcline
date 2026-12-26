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
  const sawDockedSettingRef = useRef(false);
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
    let disposed = false;
    try {
      port = chrome.runtime.connect({ name: 'arcline:native-sidepanel' });
      port.onMessage.addListener((msg: unknown) => {
        const data = msg as { type?: string } | undefined;
        if (data?.type !== 'arcline:close-sidepanel') return;
        window.close();
      });
      void chrome.windows
        ?.getCurrent?.()
        .then((win) => {
          if (!disposed && typeof win?.id === 'number') {
            port?.postMessage({ type: 'arcline:native-sidepanel-window', windowId: win.id });
          }
        })
        .catch(() => undefined);
    } catch {
      return undefined;
    }
    return () => {
      disposed = true;
      port?.disconnect();
    };
  }, [isStandaloneNativeSidePanel]);

  // Sync sidebar width CSS token with host overlay metrics
  useEffect(() => {
    document.documentElement.style.setProperty('--arcline-sidebar-w', `${hostSidebarWidth}px`);
  }, [hostSidebarWidth]);

  const sidebarDockedRef = useRef(settings.sidebarDocked);
  sidebarDockedRef.current = settings.sidebarDocked;
  useEffect(() => {
    if (!isOverlay) return;
    if (settings.sidebarDocked) {
      sawDockedSettingRef.current = true;
      setDocked(true);
    } else if (sawDockedSettingRef.current) {
      // Only leave docked mode after observing settings.sidebarDocked=true, never on initial default.
      setDocked(false);
    }
  }, [isOverlay, settings.sidebarDocked]);

  useEffect(() => {
    setHostSidebarWidth(settings.overlayWidthPx);
  }, [settings.overlayWidthPx]);

  // Keep left-edge hover overlay open while interacting with menus, modals, inline rename, or drag
  useEffect(() => {
    if (!isOverlay || window.parent === window) return;
    window.parent.postMessage({ type: FRAME_MESSAGE.overlayLock, locked: overlayLocked }, '*');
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
      { type: FRAME_MESSAGE.overlayStage, expanded: stageExpanded, pointerOutside },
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
      window.parent.postMessage({ type: FRAME_MESSAGE.overlayEnter }, '*');
    };
    const notifyLeave = (e: PointerEvent) => {
      if (e.relatedTarget !== null) return;
      window.parent.postMessage({ type: FRAME_MESSAGE.overlayLeave }, '*');
    };
    const onHostMessage = (e: MessageEvent) => {
      if (!e.isTrusted || e.source !== window.parent) return;
      const msg = e.data as { type?: string; sidebarWidth?: number; docked?: boolean } | undefined;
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
        // Never let an untrusted parent postMessage turn off docked privacy mode.
        if (typeof msg.docked === 'boolean' && (msg.docked || !sidebarDockedRef.current)) {
          setDocked(msg.docked);
        }
      }
    };
    const onDragStart = () => setIsDragging(true);
    const onDragEnd = () => setIsDragging(false);

    window.parent.postMessage({ type: FRAME_MESSAGE.requestMetrics }, '*');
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
    // Check trusted extension setting directly so a spoofed hostMetrics message cannot leak scheme.
    if (isOverlay && !docked && !settings.sidebarDocked && window.parent !== window) {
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
        { type: FRAME_MESSAGE.overlayScheme, scheme: resolvedScheme, backdrop },
        '*',
      );
    }
  }, [
    settings.theme,
    settings.sidebarDocked,
    activeTheme,
    spaceHue,
    isOverlay,
    docked,
    resolvedScheme,
  ]);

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
    window.parent.postMessage({ type: FRAME_MESSAGE.overlayReady }, '*');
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
