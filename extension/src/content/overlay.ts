import { FRAME_MESSAGE } from '../core/frame-messages';
import { CUSTOM_ACTION_COMMANDS, type TriggerCommand } from '../core/browser-commands';
import { debugWarn, initDebugLogging } from '../shared/debug-log';
import { EdgeHoverMachine } from '../core/edge-hover';
import { FRAME_TOKEN_REQUEST, type FrameTokenMessage } from '../shared/frame-auth';
import { trackResizeDrag } from '../shared/resize-drag';
import { IS_MAC } from '../core/platform';
import {
  completeSettings,
  DEFAULT_SETTINGS,
  DOCKED_BACKGROUND_KEY,
  SETTINGS_KEY,
} from '../core/settings';
import { matchCustomShortcut, matchFavoriteShortcut } from '../core/shortcut-keys';
import {
  noHotkeyModifierHeld,
  resolveSwitcherKeys,
  type SwitcherInput,
  switcherKeyDown,
  switcherModifiersReleased,
} from '../core/tab-switcher';
import type { Settings } from '../core/types';
import { holdFirstPaint } from './first-paint';
import { createPageFit } from './page-fit';

/**
 * Ultra-lightweight Vanilla JS left-edge hover overlay controller (~4.4KB gzip, zero React).
 * - Renders zero visible pixels and loads NO iframe until the user intentionally hovers the left edge.
 * - Mounts the full Arcline UI inside an isolated extension-origin iframe (`sidepanel.html?mode=overlay`).
 * - Counter-scales against browser page zoom (`Cmd+` / `Cmd-` / `Cmd0`) via `chrome.tabs.getZoom` /
 *   `onZoomChange` so Arcline's physical UI size, typography, and edge trigger remain 100% constant.
 * - Expands the iframe transparently to a full-viewport stage when a centered modal (Settings,
 *   Space editor, Theme studio) or overflowing context menu opens, while keeping the frosted-glass
 *   sidebar silhouette pinned at the left edge with zero flicker.
 * - Auto-unloads the iframe when the tab goes into the background (unless locked by active edit/modal).
 * - Self-repairs if an aggressive SPA removes the host element.
 * - Docked (`settings.sidebarDocked`): the same panel stays open flush with the window's left edge and
 *   `page-fit` lays the page out beside it. The hover machine is off meanwhile.
 */
(() => {
  if (window.top !== window) return;
  // Skip CSP-sandboxed opaque-origin documents (e.g. raw CDN images served with `CSP: sandbox`),
  // where Chromium blocks script execution in any child iframe and logs a sandbox console error.
  if (window.origin === 'null') return;
  // Bail cleanly if extension APIs are unavailable (e.g. invalidated context during reload)
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return;
  initDebugLogging();
  const HOST_ID = 'arcline-overlay-host';
  if (document.getElementById(HOST_ID)) return;
  // An SVG or XML file opened by itself cannot show HTML elements.
  if (!(document.documentElement instanceof HTMLElement)) return;

  const firstPaint = holdFirstPaint(() => {
    hostEl?.removeAttribute('data-arcline-held');
  });
  const EXT_ORIGIN = chrome.runtime?.id ? `chrome-extension://${chrome.runtime.id}` : '';
  const PANEL_URL = chrome.runtime?.getURL?.('sidepanel.html?mode=overlay') ?? '';
  const COMMAND_BAR_MODAL_URL = chrome.runtime?.getURL?.('command-bar.html?mode=modal') ?? '';
  const TAB_SWITCHER_URL = chrome.runtime?.getURL?.('tab-switcher.html?surface=frame') ?? '';

  let settings: Settings = { ...DEFAULT_SETTINGS };
  let pageZoom = 1;
  let zoomRevision = 0;
  let appliedZoomRevision = 0;
  let disposed = false;
  let stageExpanded = false;
  const framePorts = new WeakMap<HTMLIFrameElement, MessagePort>();
  let commandBarOpen = false;
  let commandBarReturnFocus: HTMLElement | null = null;
  let pendingCommandText = '';
  let previewRevision = 0;
  let commandBarOpenSeq = 0;
  let tabHidden = false;
  let nativeSidePanelOpen = false;
  /** The sidebar is shown beside this page right now (the setting, minus the cases in `syncDock`). */
  let docked = false;
  /** The docked sidebar's last background, painted until its frame is there. */
  let dockedBackground = '';
  let dockedPaint: HTMLElement | undefined;
  let glassPaint: HTMLElement | undefined;
  let settingsLoaded = false;
  let zoomKnown = false;
  let sidebarDrawn = false;
  const pageFit = createPageFit();
  let hostEl: HTMLDivElement | null = null;
  let shadow: ShadowRoot | null = null;
  let edgeEl: HTMLDivElement | null = null;
  let glassBackdropEl: HTMLDivElement | null = null;
  let panelEl: HTMLDivElement | null = null;
  let panelTintEl: HTMLDivElement | null = null;
  let iframeEl: HTMLIFrameElement | null = null;
  let reloadCardEl: HTMLDivElement | null = null;
  let cmdBackdropEl: HTMLDivElement | null = null;
  let cmdIframeEl: HTMLIFrameElement | null = null;
  let resizeEl: HTMLDivElement | null = null;
  let resizeBadgeEl: HTMLDivElement | null = null;
  // The hotkey tab switcher (background/tab-switcher-host.ts) shows its view in an extension frame
  // here. This page never sees the tab list: it only mounts the frame and forwards input.
  let switcherHostEl: HTMLDivElement | null = null;
  let switcherFrameEl: HTMLIFrameElement | null = null;
  /** Where focus was when the switcher opened, to give it back if a click moved it into the frame. */
  let switcherReturnFocus: HTMLElement | null = null;
  let switcherCancelled = false;
  let switcherSession: string | null = null;
  let switcherReleaseSent = false;
  /** What this page last saw of the hotkey modifiers (Control, Option, Command). */
  let hotkeyModifiers: 'held' | 'released' | 'unknown' = 'unknown';
  let unloadTimer: ReturnType<typeof setTimeout> | undefined;
  let repairTimer: ReturnType<typeof setTimeout> | undefined;
  let cmdLoadTimer: ReturnType<typeof setTimeout> | undefined;
  let graceCheckTimer: ReturnType<typeof setTimeout> | undefined;
  let forceOpenGraceUntil = 0;
  let lastKnownPointerX: number | null = null;
  let suppressStateReport = false;
  let preserveStage = false;
  let observer: MutationObserver | null = null;
  let dialogObserver: MutationObserver | null = null;

  const machine = new EdgeHoverMachine(
    {
      enabled: settings.edgeHoverEnabled,
      triggerWidthPx: settings.edgeTriggerWidthPx,
      openDelayMs: settings.edgeOpenDelayMs,
      closeDelayMs: settings.edgeCloseDelayMs,
      panelWidthPx: settings.overlayWidthPx,
    },
    {
      onOpen: () => showPanel(),
      onClose: () => hidePanel(),
    },
  );

  function toUnzoomedPx(clientCoord: number): number {
    return clientCoord * pageZoom;
  }

  const isSidebarShown = (): boolean => docked || machine.isOpen;

  function buildStyles(): string {
    return `
      :host {
        all: initial !important;
        position: fixed !important;
        inset: 0 !important;
        pointer-events: none !important;
        z-index: 2147483647 !important;
        display: block !important;
        visibility: visible !important;
      }
      :host([data-arcline-held]) {
        opacity: 0 !important;
      }
      .arcline-edge {
        position: fixed;
        top: 0;
        left: 0;
        bottom: 0;
        width: ${settings.edgeTriggerWidthPx}px;
        pointer-events: auto;
        background: transparent;
      }
      /* Preserves frosted glass behind the pinned left sidebar while the iframe expands to full viewport for centered modals & menus */
      .arcline-glass-backing {
        position: fixed;
        top: 6px;
        left: 6px;
        bottom: 6px;
        width: ${settings.overlayWidthPx}px;
        border-radius: 14px;
        pointer-events: none;
        visibility: hidden;
        opacity: 0;
        -webkit-backdrop-filter: blur(28px) saturate(1.25);
        backdrop-filter: blur(28px) saturate(1.25);
        box-shadow:
          0 24px 56px rgba(0, 0, 0, 0.36),
          0 4px 16px rgba(0, 0, 0, 0.18),
          0 0 0 0.5px rgba(255, 255, 255, 0.16);
      }
      .arcline-glass-backing.active {
        visibility: visible;
        opacity: 1;
      }
      .arcline-panel {
        position: fixed;
        top: 6px;
        left: 6px;
        bottom: 6px;
        width: ${settings.overlayWidthPx}px;
        border-radius: 14px;
        overflow: hidden;
        visibility: hidden;
        opacity: 0;
        pointer-events: none;
        transform: translate3d(calc(-100% - 16px), 0, 0);
        -webkit-backdrop-filter: blur(28px) saturate(1.25);
        backdrop-filter: blur(28px) saturate(1.25);
        box-shadow:
          0 24px 56px rgba(0, 0, 0, 0.36),
          0 4px 16px rgba(0, 0, 0, 0.18),
          0 0 0 0.5px rgba(255, 255, 255, 0.16);
        transition:
          transform 155ms cubic-bezier(0.32, 0.72, 0, 1),
          opacity 135ms ease,
          visibility 0s linear 155ms;
        will-change: transform, opacity;
      }
      .arcline-panel.open {
        visibility: visible;
        opacity: 1;
        pointer-events: auto;
        transform: translate3d(0, 0, 0);
        transition:
          transform 195ms cubic-bezier(0.16, 1, 0.3, 1),
          opacity 145ms ease,
          visibility 0s linear 0s;
      }
      .arcline-panel.docked {
        top: 0;
        left: 0;
        bottom: 0;
        border-radius: 0;
        visibility: visible;
        opacity: 1;
        pointer-events: auto;
        overscroll-behavior: none;
        transform: none;
        transition: none;
        will-change: auto;
        color-scheme: light dark;
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        background: light-dark(#e8e8eb, #1e1e1f);
        box-shadow: 1px 0 0 light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.1));
      }
      .arcline-glass-backing.docked {
        top: 0;
        left: 0;
        bottom: 0;
        border-radius: 0;
        box-shadow: none;
      }
      .arcline-tint {
        display: none;
        position: absolute;
        z-index: -1;
        inset: 0;
        background: light-dark(#e8e8eb, #1e1e1f);
      }
      .arcline-glass-backing > .arcline-tint {
        display: block;
        background: transparent;
        border-radius: inherit;
        overflow: hidden;
      }
      .arcline-panel.docked > .arcline-tint {
        display: block;
      }
      /* Keep an opaque backing strictly behind the sidebar column while the iframe resizes for stage-expanded. */
      .arcline-panel.docked.stage-expanded > .arcline-tint {
        right: auto;
      }
      .arcline-panel.docked.stage-expanded,
      .arcline-panel.open.stage-expanded {
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        width: auto !important;
        height: auto;
        border-radius: 0;
        overflow: visible;
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        box-shadow: none;
        background: transparent;
        transition: none;
      }
      .arcline-panel.stage-expanded .arcline-resize {
        display: none;
      }
      .arcline-panel.resizing {
        transition: none;
      }
      .arcline-frame {
        display: block;
        width: 100%;
        height: 100%;
        border: 0;
        background: transparent;
      }
      /* Keep the tint visible during both initial loading and a cold tab return. */
      .arcline-frame[inert] {
        opacity: 0;
        pointer-events: none;
      }
      .arcline-reload-card {
        box-sizing: border-box;
        width: 100%;
        height: 100%;
        padding: 24px 20px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 12px;
        background: rgba(24, 25, 32, 0.88);
        color: #f4f4f6;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      }
      @media (prefers-color-scheme: light) {
        .arcline-reload-card {
          background: rgba(250, 250, 252, 0.92);
          color: #18181b;
        }
      }
      .arcline-reload-icon {
        width: 38px;
        height: 38px;
        border-radius: 11px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(99, 102, 241, 0.18);
        color: #818cf8;
        font-size: 18px;
        font-weight: 700;
      }
      .arcline-reload-title {
        margin: 0;
        font-size: 13.5px;
        font-weight: 600;
        line-height: 1.4;
      }
      .arcline-reload-desc {
        margin: 0;
        font-size: 12px;
        line-height: 1.55;
        opacity: 0.78;
        max-width: 220px;
      }
      .arcline-reload-actions {
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 100%;
        max-width: 210px;
        margin-top: 4px;
      }
      .arcline-reload-btn {
        appearance: none;
        border: 0;
        border-radius: 9px;
        padding: 9px 14px;
        font: 600 12.5px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
        cursor: pointer;
        background: #6366f1;
        color: #ffffff;
        transition: opacity 120ms ease;
      }
      .arcline-reload-btn:hover {
        opacity: 0.92;
      }
      .arcline-reload-dismiss {
        appearance: none;
        border: 0;
        border-radius: 8px;
        padding: 6px 12px;
        font: 500 11.5px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
        cursor: pointer;
        background: transparent;
        color: inherit;
        opacity: 0.65;
      }
      .arcline-reload-dismiss:hover {
        opacity: 1;
      }
      .arcline-resize {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        width: 8px;
        cursor: ew-resize;
        touch-action: none;
        background: transparent;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .arcline-resize::after {
        content: '';
        width: 3px;
        height: 44px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.42);
        box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.25);
        opacity: 0;
        transform: scaleY(0.75);
        transition: opacity 140ms ease, transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      .arcline-resize:hover::after,
      .arcline-panel.resizing .arcline-resize::after {
        opacity: 1;
        transform: scaleY(1);
      }
      .arcline-resize-badge {
        position: fixed;
        top: 50%;
        transform: translateY(-50%);
        padding: 3px 8px;
        border-radius: 999px;
        background: rgba(24, 24, 28, 0.88);
        color: #f4f4f6;
        font: 600 11px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
        font-variant-numeric: tabular-nums;
        letter-spacing: 0.01em;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35), 0 0 0 0.5px rgba(255, 255, 255, 0.16);
        pointer-events: none;
        opacity: 0;
        transition: opacity 120ms ease;
      }
      @media (prefers-color-scheme: light) {
        .arcline-resize-badge {
          background: rgba(252, 252, 254, 0.94);
          color: #18181b;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14), 0 0 0 0.5px rgba(0, 0, 0, 0.12);
        }
      }
      .arcline-resize-badge.visible {
        opacity: 1;
      }
      .arcline-cmd-modal {
        position: fixed;
        inset: 0;
        z-index: 20;
        display: none;
        align-items: center;
        justify-content: center;
        pointer-events: auto;
        background: transparent;
        outline: none;
      }
      .arcline-cmd-modal.open {
        display: flex;
      }
      .arcline-cmd-frame {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        border: 0;
        color-scheme: light;
        background: transparent;
        opacity: 0;
        pointer-events: none;
      }
      .arcline-cmd-frame.ready {
        opacity: 1;
        pointer-events: auto;
      }
      @media (prefers-reduced-motion: reduce) {
        .arcline-panel,
        .arcline-panel.open,
        .arcline-resize::after,
        .arcline-resize-badge {
          transition: none;
        }
      }
    `;
  }

  function applyZoomCompensation(): void {
    const inv = Math.abs(pageZoom - 1) < 0.005 ? '' : String(1 / pageZoom);
    if (edgeEl) edgeEl.style.zoom = inv;
    if (glassBackdropEl) glassBackdropEl.style.zoom = inv;
    if (panelEl) panelEl.style.zoom = inv;
    if (resizeBadgeEl) resizeBadgeEl.style.zoom = inv;
    if (cmdBackdropEl) cmdBackdropEl.style.zoom = inv;
    // Chromium can leave an out-of-process frame at an earlier inherited CSS zoom, even
    // after a synchronous layout. Give it ordinary page zoom and scale its surface instead.
    for (const frame of [iframeEl, cmdIframeEl, switcherFrameEl]) {
      if (!frame) continue;
      frame.style.zoom = inv && frame !== switcherFrameEl ? String(pageZoom) : '';
      frame.style.width = frame.style.height = inv ? `${100 * pageZoom}%` : '';
      frame.style.transformOrigin = 'top left';
      frame.style.transform = inv ? `scale(${inv})` : '';
    }
  }

  function setPageZoom(nextZoom: number, revision = ++zoomRevision): void {
    // A pending resize read cannot replace the first valid zoom. An applied read or a
    // pushed zoom event can, and must not be undone by a slower, older reply.
    if (revision <= appliedZoomRevision) return;
    if (!Number.isFinite(nextZoom) || nextZoom <= 0.1 || nextZoom > 10) return;
    appliedZoomRevision = revision;
    pageZoom = nextZoom;
    syncDock();
  }

  /**
   * The extension iframe is out-of-process and gets no pointerout when the pointer moves onto the
   * page, so hover state inside it (folder previews) would outlive the pointer. A pointermove on the
   * page itself is the proof the pointer is out, sent once until the pointer is back on the panel.
   * The panel's pointerleave is not enough: after the full-viewport stage shrinks, the page still
   * holds a stale pointer position and fires no leave when the pointer really goes.
   */
  let sidebarToldPointerOutside = false;
  function tellSidebarPointerOutside(): void {
    if (sidebarToldPointerOutside) return;
    sidebarToldPointerOutside = true;
    postToSidebar({ type: FRAME_MESSAGE.hostPointerOutside });
  }

  function postToSidebar(message: { type: string; [key: string]: unknown }): void {
    if (iframeEl) framePorts.get(iframeEl)?.postMessage(message);
  }

  function postHostMetrics(): void {
    postToSidebar({
      type: FRAME_MESSAGE.hostMetrics,
      incognito: chrome.extension?.inIncognitoContext !== false,
      sidebarWidth: settings.overlayWidthPx,
      stageWidth: Math.round(
        toUnzoomedPx(
          window.visualViewport?.scale === 1 ? window.visualViewport.width : window.innerWidth,
        ),
      ),
      docked,
    });
  }

  function applyDimensions(): void {
    if (edgeEl) {
      edgeEl.style.width = `${settings.edgeTriggerWidthPx}px`;
      edgeEl.style.pointerEvents =
        settings.edgeHoverEnabled && !nativeSidePanelOpen && !docked ? 'auto' : 'none';
    }
    if (glassBackdropEl) {
      glassBackdropEl.style.width = `${settings.overlayWidthPx}px`;
    }
    if (panelEl && !stageExpanded) {
      panelEl.style.width = `${settings.overlayWidthPx}px`;
    }
    if (panelTintEl) {
      panelTintEl.style.width = `${settings.overlayWidthPx}px`;
    }
    applyZoomCompensation();
    if (docked) pageFit.show(settings.overlayWidthPx / pageZoom);
    postHostMetrics();
  }

  function setStageExpanded(expanded: boolean): void {
    if (stageExpanded === expanded) return;
    cancelResize?.();
    stageExpanded = expanded && isSidebarShown();
    previewRevision += 1;
    if (stageExpanded) {
      // Paint the exact Space-tinted glass backing BEFORE resizing the cross-origin iframe
      // so Chromium's 1-frame OOPIF resize re-rasterization never flashes blank.
      // Docked mode is already opaque and keeps no backing blur layer behind itself.
      if (!docked && glassBackdropEl) {
        glassBackdropEl.classList.add('active');
        void glassBackdropEl.offsetWidth;
      }
      if (panelEl) {
        panelEl.classList.add('stage-expanded');
      }
      postHostMetrics();
    } else {
      if (panelEl) {
        panelEl.classList.remove('stage-expanded');
        panelEl.style.width = `${settings.overlayWidthPx}px`;
      }
      postHostMetrics();
      requestAnimationFrame(() => {
        if (!stageExpanded) {
          glassBackdropEl?.classList.remove('active');
        }
      });
    }
  }

  /**
   * Paints a Space's colours where the page cannot read them: a colour the user mixed would tell
   * every site that it is the same person.
   */
  function addTint(parent: HTMLElement) {
    const layer = document.createElement('div');
    layer.className = 'arcline-tint';
    const paint = document.createElement('div');
    paint.style.cssText = 'position: absolute; inset: 0;';
    layer.attachShadow({ mode: 'closed' }).append(paint);
    parent.prepend(layer);
    return { layer, paint };
  }

  function setDockedBackground(value: unknown): void {
    // An Incognito page must not show it is the same person's either.
    if (chrome.extension?.inIncognitoContext !== false) return;
    const next = typeof value === 'string' && isSafeBackdropCss(value) ? value : '';
    dockedBackground = next;
    if (dockedPaint) dockedPaint.style.background = next;
  }

  function ensureHostMounted(): void {
    if (disposed || !document.documentElement) return;
    if (hostEl?.isConnected) return;

    cancelResize?.();
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-arcline-overlay', 'true');
    // The hold on the first paint does not reach a host that resets every style on itself.
    host.toggleAttribute('data-arcline-held', firstPaint.held);
    const root = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = buildStyles();

    const edge = document.createElement('div');
    edge.className = 'arcline-edge';
    edge.setAttribute('data-arcline-edge', 'true');
    edge.setAttribute('role', 'region');
    edge.setAttribute('aria-label', 'Arcline Sidebar Edge Trigger');

    const glassBackdrop = document.createElement('div');
    glassBackdrop.className = 'arcline-glass-backing';
    glassBackdrop.classList.toggle('docked', docked);
    glassBackdrop.setAttribute('data-arcline-glass-backing', 'true');

    const panel = document.createElement('div');
    panel.className = 'arcline-panel';
    panel.classList.toggle('docked', docked);
    panel.setAttribute('data-arcline-panel', 'true');

    const resize = document.createElement('div');
    resize.className = 'arcline-resize';
    resize.setAttribute('data-arcline-resize', 'true');

    const badge = document.createElement('div');
    badge.className = 'arcline-resize-badge';
    badge.setAttribute('aria-hidden', 'true');

    const cmdModal = document.createElement('div');
    cmdModal.className = 'arcline-cmd-modal';
    cmdModal.setAttribute('data-arcline-command-modal', 'true');
    cmdModal.tabIndex = -1;
    cmdModal.addEventListener('pointerdown', (event) => event.preventDefault());

    panel.append(resize);
    panel.addEventListener(
      'wheel',
      (e) => {
        if (!stageExpanded || toUnzoomedPx(e.clientX) <= settings.overlayWidthPx) {
          e.preventDefault();
        }
      },
      { passive: false },
    );
    root.append(style, edge, glassBackdrop, panel, badge, cmdModal);
    document.documentElement.append(host);

    hostEl = host;
    shadow = root;
    edgeEl = edge;
    glassBackdropEl = glassBackdrop;
    panelEl = panel;
    iframeEl = null;
    resizeEl = resize;
    resizeBadgeEl = badge;
    cmdBackdropEl = cmdModal;

    // The edge only opens the sidebar. Once it is open, page pointermoves keep it open. When the
    // full-viewport stage shrinks, Chromium fires enter here for the page's last pointer position,
    // which is stale (often the edge the sidebar was opened from) and would cancel the close.
    const onEdgeEnter = (e: PointerEvent | MouseEvent) => {
      if (!e.isTrusted) return;
      if (document.hidden || tabHidden || nativeSidePanelOpen || unloadTimer !== undefined) return;
      if (machine.isOpen) return;
      machine.handlePointerMove(1, e.buttons);
    };
    edge.addEventListener('pointerenter', onEdgeEnter);
    edge.addEventListener('mouseenter', onEdgeEnter);
    edge.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      if (!document.hidden && !tabHidden && !nativeSidePanelOpen && settings.edgeHoverEnabled) {
        machine.forceOpen();
      }
    });

    panel.addEventListener('pointerenter', (e) => {
      if (!e.isTrusted) return;
      sidebarToldPointerOutside = false;
      machine.handlePointerEnterPanel();
    });
    panel.addEventListener('mouseenter', (e) => {
      if (e.isTrusted) machine.handlePointerEnterPanel();
    });
    panel.addEventListener('pointerleave', (e) => {
      if (!e.isTrusted) return;
      // May come from a stale pointer position after the stage shrinks, so it does not count as the
      // one page-move notice below; an extra notice only makes the sidebar wait for a real move.
      if (e.relatedTarget !== iframeEl) postToSidebar({ type: FRAME_MESSAGE.hostPointerOutside });
      if (stageExpanded || Date.now() < forceOpenGraceUntil) return;
      // Ignore synthetic leave when cursor enters the child cross-origin extension iframe (OOPIF)
      // or rests in the 8px left gutter between screen edge and floating panel.
      if (iframeEl && e.relatedTarget === iframeEl) return;
      const rect = panel.getBoundingClientRect();
      if (
        e.clientX >= 0 &&
        e.clientX <= rect.right + 4 &&
        e.clientY >= 0 &&
        e.clientY <= rect.bottom + 4
      ) {
        return;
      }
      machine.handlePointerLeavePanel();
    });

    glassPaint = addTint(glassBackdrop).paint;
    const tint = addTint(panel);
    panelTintEl = tint.layer;
    dockedPaint = tint.paint;
    dockedPaint.style.background = dockedBackground;

    wireResizeHandle(resize);
    applyDimensions();
    if (docked) {
      ensureSidebarIframeMounted();
      // The page can paint from here on; a slow sidebar must not keep it waiting.
      if (firstPaintTimer) clearTimeout(firstPaintTimer);
      firstPaintTimer = setTimeout(showPage, FIRST_PAINT_HOLD_MS);
    }
  }

  let cancelResize: (() => void) | undefined;

  function wireResizeHandle(handle: HTMLDivElement): void {
    handle.addEventListener('pointerdown', (startEvent) => {
      if (
        !startEvent.isTrusted ||
        !startEvent.isPrimary ||
        startEvent.button !== 0 ||
        !panelEl ||
        cancelResize ||
        !isSidebarShown()
      )
        return;
      const initial = settings.overlayWidthPx;
      startEvent.preventDefault();
      startEvent.stopPropagation();
      previewRevision += 1;
      machine.setResizing(true);
      panelEl.classList.add('resizing');
      if (iframeEl) iframeEl.style.pointerEvents = 'none';
      if (resizeBadgeEl) {
        resizeBadgeEl.textContent = `${settings.overlayWidthPx}px`;
        resizeBadgeEl.style.left = `${settings.overlayWidthPx + 16}px`;
        resizeBadgeEl.classList.add('visible');
      }

      const resize = (width: number) => {
        if (width === settings.overlayWidthPx) return;
        settings = { ...settings, overlayWidthPx: width };
        applyDimensions();
        machine.updateConfig(currentConfig());
        if (resizeBadgeEl) {
          resizeBadgeEl.textContent = `${width}px`;
          resizeBadgeEl.style.left = `${width + 16}px`;
        }
      };
      cancelResize = trackResizeDrag(
        handle,
        startEvent,
        (clientX) => {
          const max = docked
            ? Math.min(560, Math.floor(toUnzoomedPx(window.innerWidth) - MIN_DOCKED_PAGE_PX))
            : 560;
          resize(
            Math.max(220, Math.min(max, Math.round(toUnzoomedPx(clientX) - (docked ? 0 : 8)))),
          );
        },
        (commit) => {
          cancelResize = undefined;
          panelEl?.classList.remove('resizing');
          resizeBadgeEl?.classList.remove('visible');
          if (iframeEl) iframeEl.style.pointerEvents = '';
          machine.setResizing(false);
          if (!commit) resize(initial);
          else if (settings.overlayWidthPx !== initial)
            void persistSettings({ overlayWidthPx: settings.overlayWidthPx });
        },
      );
    });
  }

  function currentConfig() {
    return {
      enabled: settings.edgeHoverEnabled && !docked,
      triggerWidthPx: settings.edgeTriggerWidthPx,
      openDelayMs: settings.edgeOpenDelayMs,
      closeDelayMs: settings.edgeCloseDelayMs,
      panelWidthPx: settings.overlayWidthPx,
    };
  }

  const FIRST_PAINT_HOLD_MS = 150;
  let firstPaintTimer: ReturnType<typeof setTimeout> | undefined;
  const UPDATE_CHECK_MS = 2000;
  let updateCheck: ReturnType<typeof setInterval> | undefined;
  /** Less room than this for the page is worse than no sidebar. */
  const MIN_DOCKED_PAGE_PX = 360;

  function canDockHere(): boolean {
    // The Start Guide teaches the hover sidebar. A pop-up window has no toolbar and is sized to its page.
    if (
      location.protocol === 'chrome-extension:' &&
      location.pathname.endsWith('/onboarding.html')
    ) {
      return false;
    }
    if (!window.toolbar.visible || document.fullscreenElement) return false;
    return toUnzoomedPx(window.innerWidth) >= settings.overlayWidthPx + MIN_DOCKED_PAGE_PX;
  }

  /** Brings the docked sidebar in line with the setting and with what this page and window allow. */
  function syncDock(): void {
    if (disposed || (settings.sidebarDocked && !zoomKnown)) return;
    const next = settings.sidebarDocked && !nativeSidePanelOpen && canDockHere();
    if (next !== docked) {
      cancelResize?.();
      const keepStage = stageExpanded;
      docked = next;
      previewRevision += 1;
      // Closes the hover sidebar when docking, and turns the edge back on when undocking.
      suppressStateReport = docked;
      preserveStage = keepStage;
      try {
        machine.updateConfig(currentConfig());
      } finally {
        suppressStateReport = false;
        preserveStage = false;
      }
      if (!keepStage) setStageExpanded(false);
      panelEl?.classList.toggle('docked', docked);
      glassBackdropEl?.classList.toggle('docked', docked);
      clearInterval(updateCheck);
      if (docked) {
        // Drop any hover backdrop and scheme class so the page cannot read the Space's colour or theme.
        if (glassBackdropEl) glassBackdropEl.style.background = '';
        if (glassPaint) glassPaint.style.background = '';
        resizeBadgeEl?.classList.remove('light');
        // An update of the extension takes the sidebar's frame away without telling this page.
        updateCheck = setInterval(teardownIfInvalidated, UPDATE_CHECK_MS);
        overlayAuthRetries = 0;
        // With no body yet, the observer below mounts the panel as soon as there is one.
        if (document.body) ensureHostMounted();
        followModalDialog();
        ensureSidebarIframeMounted();
      } else {
        pageFit.hide();
        // If the user undocked from inside Settings/modal, keep the panel open so the dialog stays visible.
        if (keepStage) {
          machine.forceOpen();
          machine.setLocked(true);
        } else {
          unloadIframeIfIdle();
        }
      }
    }
    applyDimensions();
  }

  function watchDialogs(childList: boolean): void {
    dialogObserver?.observe(document, { subtree: true, childList, attributeFilter: ['open'] });
  }

  function activeModal(): Element | null {
    // DOM order and opening order need not agree. Only the top modal can be
    // focused or hit, and clicking its backdrop also targets that dialog.
    const focused = document.activeElement?.closest('dialog:modal');
    if (focused) return focused;
    const dialogs = document.querySelectorAll('dialog:modal');
    if (dialogs.length < 2) return dialogs[0] ?? null;
    return (
      document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog:modal') ?? null
    );
  }

  /**
   * An open modal dialog makes everything outside it unclickable, the sidebar included, so the host
   * moves inside the dialog while it is open. `moveBefore` keeps the sidebar's frame loaded.
   */
  function followModalDialog(): void {
    if (!hostEl || typeof document.documentElement.moveBefore !== 'function') return;
    const home = (docked && activeModal()) || document.documentElement;
    if (!hostEl.isConnected) {
      // Removed together with the dialog it was in.
      hostEl.popover = null;
      document.documentElement.append(hostEl);
      watchDialogs(false);
    }
    if (hostEl.parentNode === home) return;
    if (hostEl.popover) {
      try {
        hostEl.hidePopover();
      } catch {
        // Already detached or closed.
      }
    }
    home.moveBefore(hostEl, null);
    // A page may also take the open dialog out of the document without closing it.
    watchDialogs(home !== document.documentElement);
    if (home === document.documentElement) {
      hostEl.popover = null;
    } else {
      // In the top layer itself, so a transform on the dialog cannot displace it.
      hostEl.popover = 'manual';
      try {
        hostEl.showPopover();
      } catch {
        hostEl.popover = null;
      }
    }
  }

  let overlayAuthRetries = 0;

  function isExtensionInvalidated(): boolean {
    try {
      return typeof chrome === 'undefined' || !chrome.runtime?.id;
    } catch {
      return true;
    }
  }

  function clearReloadNotice(): void {
    if (reloadCardEl) {
      reloadCardEl.remove();
      reloadCardEl = null;
    }
  }

  function showReloadNotice(): void {
    clearInterval(updateCheck);
    ensureHostMounted();
    if (!panelEl) return;
    removeSidebarFrame();
    if (reloadCardEl?.isConnected) return;

    const isJa = typeof navigator !== 'undefined' && /^ja/i.test(navigator.language || '');
    const card = document.createElement('div');
    card.className = 'arcline-reload-card';
    card.setAttribute('data-arcline-reload-notice', 'true');
    card.setAttribute('role', 'status');

    const icon = document.createElement('div');
    icon.className = 'arcline-reload-icon';
    icon.textContent = '↻';

    const title = document.createElement('p');
    title.className = 'arcline-reload-title';
    title.textContent = isJa ? 'Arcline が更新されました' : 'Arcline was updated';

    const desc = document.createElement('p');
    desc.className = 'arcline-reload-desc';
    desc.textContent = isJa
      ? 'サイドバーを再表示するには、このページを再読み込みしてください。'
      : 'Reload this page to reconnect the Arcline sidebar.';

    const actions = document.createElement('div');
    actions.className = 'arcline-reload-actions';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'arcline-reload-btn';
    reloadBtn.textContent = isJa ? 'ページを再読み込み' : 'Reload page';
    reloadBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      window.location.reload();
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'arcline-reload-dismiss';
    dismissBtn.textContent = isJa ? '閉じる' : 'Close';
    dismissBtn.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      // Docked, the page gets the sidebar's place back.
      if (docked) cleanup();
      else machine.forceClose();
    });

    actions.append(reloadBtn, dismissBtn);
    card.append(icon, title, desc, actions);
    panelEl.prepend(card);
    reloadCardEl = card;
  }

  function armForceOpenGrace(durationMs: number): void {
    forceOpenGraceUntil = Date.now() + durationMs;
    if (graceCheckTimer) clearTimeout(graceCheckTimer);
    graceCheckTimer = setTimeout(() => {
      graceCheckTimer = undefined;
      if (
        machine.isOpen &&
        !machine.isLocked &&
        !stageExpanded &&
        lastKnownPointerX !== null &&
        lastKnownPointerX > settings.overlayWidthPx + 12
      ) {
        machine.handlePointerLeavePanel();
      }
    }, durationMs + 24);
  }

  async function requestFrameToken(kind: 'overlay' | 'modal'): Promise<string | null> {
    if (isExtensionInvalidated()) return null;
    try {
      const res = (await chrome.runtime.sendMessage({ arclineIssueFrameToken: kind })) as
        | { ok?: boolean; token?: string }
        | undefined;
      return res?.ok && typeof res.token === 'string' ? res.token : null;
    } catch {
      teardownIfInvalidated();
      return null;
    }
  }

  function isSafeBackdropCss(value: string): boolean {
    if (value.length > 4096) return false;
    if (/[;{}\r\n]|url\s*\(|expression\s*\(|@import/i.test(value)) return false;
    return true;
  }

  function showPage(): void {
    if (firstPaintTimer) clearTimeout(firstPaintTimer);
    firstPaintTimer = undefined;
    hostEl?.removeAttribute('data-arcline-held');
    firstPaint.release();
  }

  /** Shows the page once it can stay as it is: with the sidebar drawn, or known to have none. */
  function showPageWhenSettled(): void {
    // Whether there is room for the sidebar depends on the zoom.
    if (!settingsLoaded || (settings.sidebarDocked && !zoomKnown)) return;
    if (!docked || sidebarDrawn) showPage();
  }

  function reportOverlayState(state: 'open' | 'closed'): void {
    if (suppressStateReport || !chrome.runtime?.id) return;
    chrome.runtime
      .sendMessage({ arclineOverlayState: state })
      .catch(debugWarn('overlay: overlay state'));
  }

  function mountSidebarIframe(src: string): void {
    if (!panelEl || iframeEl?.isConnected) return;
    clearReloadNotice();
    const iframe = document.createElement('iframe');
    iframe.className = 'arcline-frame';
    iframe.inert = true;
    // Must match sidepanel.html's :root `color-scheme: light dark`; any mismatch makes Chromium
    // paint an opaque white/dark canvas across the whole page when the stage expands.
    iframe.style.colorScheme = 'light dark';
    iframe.setAttribute('title', 'Arcline Sidebar');
    iframe.setAttribute('allow', 'clipboard-write');
    iframe.src = src;
    sidebarDrawn = false;
    panelEl.prepend(iframe);
    iframeEl = iframe;
    applyZoomCompensation();
  }

  /** Asked for while the frame loads, so its first question finds the answer under way. */
  let sidebarToken: Promise<string | null> | null = null;

  /** Tries again while the Service Worker is restarting and the sidebar is in view. */
  async function sidebarTokenWithRetries(): Promise<string | null> {
    for (;;) {
      const token = await requestFrameToken('overlay');
      if (token || !isSidebarShown() || overlayAuthRetries >= 2) return token;
      overlayAuthRetries += 1;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  async function answerFrame(frame: HTMLIFrameElement, kind: 'overlay' | 'modal'): Promise<void> {
    let request: Promise<string | null>;
    if (kind === 'overlay') {
      request = sidebarToken ?? sidebarTokenWithRetries();
      sidebarToken = null;
    } else {
      request = requestFrameToken('modal');
    }
    const answer: FrameTokenMessage = { arclineFrameToken: await request };
    if (!frame.isConnected || !frame.contentWindow || disposed) return;
    const { port1, port2 } = new MessageChannel();
    // A reissue can cross the first answer. Use the port the verified frame actually chose.
    port1.onmessage = (event) => {
      if (!frame.isConnected || (frame !== iframeEl && frame !== cmdIframeEl)) {
        port1.close();
        return;
      }
      if (framePorts.get(frame) !== port1) {
        framePorts.get(frame)?.close();
        framePorts.set(frame, port1);
      }
      onFrameMessage(frame, event.data);
    };
    frame.contentWindow.postMessage(answer, EXT_ORIGIN, [port2]);
  }

  function ensureSidebarIframeMounted(): void {
    if (disposed || !panelEl) return;
    // A tab opened in the background loads the sidebar when it is first looked at.
    if (docked && document.hidden) return;
    if (isExtensionInvalidated()) {
      showReloadNotice();
      return;
    }
    if (iframeEl?.isConnected || !PANEL_URL) return;
    sidebarToken = sidebarTokenWithRetries();
    mountSidebarIframe(docked ? `${PANEL_URL}#docked=${settings.overlayWidthPx}` : PANEL_URL);
  }

  function showPanel(): void {
    if (nativeSidePanelOpen) return;
    ensureHostMounted();
    if (!panelEl) return;
    if (unloadTimer) {
      clearTimeout(unloadTimer);
      unloadTimer = undefined;
    }
    overlayAuthRetries = 0;
    ensureSidebarIframeMounted();
    panelEl.classList.add('open');
    previewRevision += 1;
    postHostMetrics();
    reportOverlayState('open');
  }

  function hidePanel(): void {
    // The pointer is no longer over the sidebar, wherever the iframe last saw it.
    tellSidebarPointerOutside();
    if (!preserveStage) setStageExpanded(false);
    panelEl?.classList.remove('open');
    reportOverlayState('closed');
  }

  function revealCommandBarFrame(): void {
    if (cmdLoadTimer) {
      clearTimeout(cmdLoadTimer);
      cmdLoadTimer = undefined;
    }
    if (!commandBarOpen || !cmdIframeEl) return;
    if (isExtensionInvalidated()) {
      closeCommandBarModal(true);
      return;
    }
    cmdIframeEl.classList.add('ready');
    postToCommandBar({ type: FRAME_MESSAGE.commandBarShow, initialText: pendingCommandText });
    pendingCommandText = '';
    cmdIframeEl.focus();
  }

  let commandBarOpenGraceUntil = 0;

  function postToCommandBar(message: { type: string; initialText?: string }): void {
    if (cmdIframeEl) framePorts.get(cmdIframeEl)?.postMessage(message);
  }

  function openCommandBarModal(): void {
    ensureHostMounted();
    if (!cmdBackdropEl || !COMMAND_BAR_MODAL_URL) return;
    if (commandBarOpen) return;
    const active = deepActiveElement();
    commandBarReturnFocus = active instanceof HTMLElement ? active : null;
    const seq = ++commandBarOpenSeq;
    commandBarOpenGraceUntil = Date.now() + 450;
    if (cmdLoadTimer) {
      clearTimeout(cmdLoadTimer);
      cmdLoadTimer = undefined;
    }
    commandBarOpen = true;
    previewRevision += 1;
    cmdBackdropEl.classList.add('open');
    // Move focus out of the page immediately, including while the first token is in flight.
    cmdBackdropEl.focus({ preventScroll: true });
    // Reuse the iframe while this tab stays open so history and the sidebar snapshot are not
    // fetched again. A hidden tab drops the frame (see performTabHiddenUnload) to release RAM.
    if (
      cmdIframeEl?.isConnected &&
      cmdIframeEl.src === COMMAND_BAR_MODAL_URL &&
      framePorts.has(cmdIframeEl)
    ) {
      revealCommandBarFrame();
      return;
    }
    cmdIframeEl?.remove();
    const cmdFrame = document.createElement('iframe');
    cmdFrame.className = 'arcline-cmd-frame';
    cmdFrame.style.colorScheme = 'light';
    cmdFrame.setAttribute('title', 'Arcline Command Bar');
    cmdFrame.setAttribute('allow', 'clipboard-write');
    // A port authenticates one document. A navigation can reuse its iframe element.
    let loaded = false;
    cmdFrame.addEventListener('load', () => {
      if (loaded && cmdFrame === cmdIframeEl) closeCommandBarModal(true);
      loaded = true;
    });
    cmdFrame.src = COMMAND_BAR_MODAL_URL;
    cmdBackdropEl.append(cmdFrame);
    cmdIframeEl = cmdFrame;
    applyZoomCompensation();
    cmdLoadTimer = setTimeout(() => {
      // Never focus an empty frame while authentication or history is still pending.
      if (seq === commandBarOpenSeq) closeCommandBarModal(true);
    }, 6000);
  }

  let switcherReadyTimer: ReturnType<typeof setTimeout> | undefined;
  /** Longer than the Service Worker's own wait for the frame (2 s), so that one normally wins. */
  const SWITCHER_READY_TIMEOUT_MS = 2500;

  function closeTabSwitcher(session?: string): void {
    if (session !== undefined && session !== switcherSession) return;
    clearTimeout(switcherReadyTimer);
    // Removing a focused OOPIF can leave the visible document reporting hasFocus() = false.
    // Restore the page control while this tab still owns focus.
    const focusWasInFrame = switcherHostEl !== null && document.activeElement === switcherHostEl;
    const lostFocus = switcherCancelled && document.activeElement === document.body;
    switcherCancelled = false;
    switcherSession = null;
    // Esc can leave the body active even if focus never reached the frame. A dismiss
    // on tab change, or a deliberate move to a different control, must keep its focus.
    if (
      (focusWasInFrame || lostFocus) &&
      switcherReturnFocus?.isConnected &&
      !document.hidden &&
      document.hasFocus()
    ) {
      switcherReturnFocus.focus({ preventScroll: true });
    }
    switcherReturnFocus = null;
    switcherHostEl?.remove();
    switcherHostEl = null;
    switcherFrameEl = null;
  }

  function deepActiveElement(): Element | null {
    let el: Element | null = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  function sendSwitcherInput(input: SwitcherInput): void {
    const session = switcherSession;
    if (!session || !chrome.runtime?.id) return;
    if (input.type === 'cancel') switcherCancelled = true;
    if (input.type === 'dismiss') switcherCancelled = false;
    if (input.type === 'release') {
      if (switcherReleaseSent) return;
      switcherReleaseSent = true;
    }
    chrome.runtime
      .sendMessage({ arclineSwitcherInput: { session, input } })
      .then((res) => {
        if (!(res as { ok?: boolean } | undefined)?.ok) closeTabSwitcher(session);
      })
      .catch(() => closeTabSwitcher(session));
  }

  /** Focus inside a child frame (a video player, an editor, the sidebar) keeps keys from this page. */
  function focusIsInChildFrame(): boolean {
    return /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(deepActiveElement()?.tagName ?? '');
  }

  /**
   * The Service Worker asks to show the switcher here. Only a page that has keyboard focus itself
   * sees the modifier go up; otherwise the switcher opens in its own window.
   */
  function showTabSwitcher(session: string): { handled: boolean; released?: boolean } {
    if (!TAB_SWITCHER_URL || document.hidden || !document.hasFocus() || focusIsInChildFrame()) {
      return { handled: false };
    }
    // Released before the Service Worker asked: a quick tap, switch without showing anything.
    if (hotkeyModifiers === 'released') return { handled: true, released: true };
    closeTabSwitcher();
    const active = deepActiveElement();
    switcherReturnFocus = active instanceof HTMLElement ? active : null;
    // Its own host with a closed shadow root: the page cannot reach the frame or its URL, which
    // names the session.
    const host = document.createElement('div');
    host.setAttribute('data-arcline-tab-switcher', 'true');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial !important;
        position: fixed !important;
        inset: 0 !important;
        pointer-events: none !important;
        z-index: 2147483647 !important;
        display: block !important;
      }
      /* The page's own ::backdrop rules would paint behind the switcher. */
      :host::backdrop {
        display: none !important;
      }
      /* Install the input surface before drawing the list. Changing hit testing on
         the first painted frame can deliver the first click to the underlying page. */
      iframe {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        border: 0;
        background: transparent;
        opacity: 0;
        pointer-events: auto;
      }
      iframe.ready {
        opacity: 1;
      }
    `;
    const frame = document.createElement('iframe');
    // Matches the view's own color scheme, so the frame stays transparent around the panel.
    frame.style.colorScheme = 'dark';
    frame.setAttribute('title', 'Arcline Tab Switcher');
    frame.src = `${TAB_SWITCHER_URL}#${session}`;
    // A first click can hit the iframe element itself before Chromium routes
    // input to its process. Keep page focus and use the session's private port
    // to let the view resolve the point. Normal child clicks never bubble here.
    frame.addEventListener('mousedown', (event) => {
      if (event.isTrusted) event.preventDefault();
    });
    const relayClick = (event: MouseEvent) => {
      if (!event.isTrusted || frame !== switcherFrameEl || !frame.classList.contains('ready'))
        return;
      if (event.type === 'contextmenu' && !event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = frame.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      if (x >= 0 && x < 1 && y >= 0 && y < 1) sendSwitcherInput({ type: 'frameClick', x, y });
    };
    frame.addEventListener('click', relayClick);
    frame.addEventListener('contextmenu', relayClick);
    root.append(style, frame);
    // In the browser's top layer, so a page's modal dialog or full-screen video cannot cover it.
    // A modal dialog also makes everything outside it unclickable, so go inside it: else a click
    // on a card would fall through to the page.
    host.popover = 'manual';
    (active?.closest('dialog:modal') ?? activeModal() ?? document.documentElement).append(host);
    try {
      host.showPopover();
    } catch (err) {
      // It still shows as an ordinary fixed element.
      debugWarn('overlay: switcher popover')(err);
    }
    switcherHostEl = host;
    switcherFrameEl = frame;
    switcherSession = session;
    switcherReleaseSent = false;
    // While a session is open this page forwards every key press instead of using
    // them. If the view never shows (the Service Worker died, the close message was lost), stop.
    switcherReadyTimer = setTimeout(() => {
      if (!frame.classList.contains('ready')) closeTabSwitcher(session);
    }, SWITCHER_READY_TIMEOUT_MS);
    applyZoomCompensation();
    return { handled: true, released: false };
  }

  function closeCommandBarModal(destroy = false): void {
    commandBarOpenSeq += 1;
    if (cmdLoadTimer) {
      clearTimeout(cmdLoadTimer);
      cmdLoadTimer = undefined;
    }
    if (!commandBarOpen && !destroy) return;
    const active = deepActiveElement();
    const restoreFocus = active && (active === cmdBackdropEl || active === cmdIframeEl);
    commandBarOpen = false;
    pendingCommandText = '';
    cmdBackdropEl?.classList.remove('open');
    cmdIframeEl?.classList.remove('ready');
    if (!destroy) postToCommandBar({ type: FRAME_MESSAGE.commandBarHide });
    if (destroy && cmdIframeEl) {
      framePorts.get(cmdIframeEl)?.close();
      cmdIframeEl.remove();
      cmdIframeEl = null;
    }
    if (restoreFocus && !disposed) commandBarReturnFocus?.focus({ preventScroll: true });
    commandBarReturnFocus = null;
  }

  function unloadIframeIfIdle(): void {
    if (!iframeEl || machine.isOpen || machine.isLocked) return;
    if (docked && !document.hidden) return;
    removeSidebarFrame();
  }

  function removeSidebarFrame(): void {
    if (!iframeEl) return;
    framePorts.get(iframeEl)?.close();
    iframeEl.remove();
    iframeEl = null;
    sidebarDrawn = false;
    sidebarToken = null;
  }

  async function persistSettings(patch: Partial<Settings>): Promise<void> {
    try {
      const res = await chrome.storage.local.get(SETTINGS_KEY);
      const merged = completeSettings({
        ...(res[SETTINGS_KEY] as Partial<Settings> | undefined),
        ...patch,
      });
      await chrome.storage.local.set({ [SETTINGS_KEY]: merged });
    } catch {
      teardownIfInvalidated();
    }
  }

  async function loadInitialSettings(): Promise<void> {
    try {
      const res = await chrome.storage.local.get(
        chrome.extension?.inIncognitoContext === false
          ? [SETTINGS_KEY, DOCKED_BACKGROUND_KEY]
          : SETTINGS_KEY,
      );
      settings = completeSettings(res[SETTINGS_KEY] as Partial<Settings> | undefined);
      setDockedBackground(res[DOCKED_BACKGROUND_KEY]);
      machine.updateConfig(currentConfig());
      syncDock();
    } catch {
      teardownIfInvalidated();
    } finally {
      settingsLoaded = true;
      showPageWhenSettled();
    }
  }

  async function loadInitialState(): Promise<{ autoOpen: boolean }> {
    const revision = ++zoomRevision;
    try {
      const res = (await chrome.runtime.sendMessage({ arclineInit: true })) as
        | { zoom?: number; autoOpen?: boolean; nativeSidePanelOpen?: boolean }
        | undefined;
      if (typeof res?.zoom === 'number') setPageZoom(res.zoom, revision);
      if (typeof res?.nativeSidePanelOpen === 'boolean') {
        setNativeSidePanelOpen(res.nativeSidePanelOpen);
      }
      return { autoOpen: Boolean(res?.autoOpen) && !nativeSidePanelOpen };
    } catch {
      return { autoOpen: false };
    } finally {
      zoomKnown = true;
      syncDock();
      showPageWhenSettled();
    }
  }

  function setNativeSidePanelOpen(open: boolean): void {
    nativeSidePanelOpen = open;
    if (open && machine.isOpen) {
      suppressStateReport = true;
      try {
        machine.forceClose();
      } finally {
        suppressStateReport = false;
      }
    }
    syncDock();
  }

  async function refreshZoom(): Promise<void> {
    const revision = ++zoomRevision;
    try {
      const res = (await chrome.runtime.sendMessage({ arclineGetZoom: true })) as
        | { zoom?: number }
        | undefined;
      if (revision === zoomRevision && typeof res?.zoom === 'number') {
        setPageZoom(res.zoom, revision);
      }
    } catch {
      // Ignore if SW is unavailable during teardown
    }
  }

  /** When the browser would run a `document_idle` script: a page still being built sees no extra element. */
  function pageIdle(): Promise<void> {
    if (document.readyState !== 'loading') return Promise.resolve();
    return new Promise((resolve) => {
      document.addEventListener('DOMContentLoaded', () => setTimeout(resolve, 0), { once: true });
    });
  }

  async function bootstrapOverlay(): Promise<void> {
    const [init] = await Promise.all([loadInitialState(), loadInitialSettings(), pageIdle()]);
    if (disposed) return;
    ensureHostMounted();
    const explicitEmptySpaceOpen =
      location.protocol === 'chrome-extension:' &&
      new URLSearchParams(location.search).get('openOverlay') === '1';
    if (!docked && (explicitEmptySpaceOpen || init.autoOpen)) {
      armForceOpenGrace(360);
      machine.forceOpen();
    }
  }

  function teardownIfInvalidated(): void {
    if (isExtensionInvalidated() && isSidebarShown()) {
      showReloadNotice();
    }
  }

  /** Drop extension frames whose token and message channel will not survive bfcache. */
  function suspendForBfcache(): void {
    if (unloadTimer) clearTimeout(unloadTimer);
    unloadTimer = undefined;
    if (graceCheckTimer) clearTimeout(graceCheckTimer);
    graceCheckTimer = undefined;
    forceOpenGraceUntil = 0;
    closeTabSwitcher();
    closeCommandBarModal(true);
    sidebarToken = null;
    overlayAuthRetries = 0;
    removeSidebarFrame();
    setStageExpanded(false);
  }

  function onPageHide(event: PageTransitionEvent): void {
    // persisted: the document is frozen and this script will not run again.
    // Tearing down the host here leaves the restored page with no overlay.
    if (event.persisted) {
      suspendForBfcache();
      return;
    }
    cleanup();
  }

  function onPageShow(event: PageTransitionEvent): void {
    if (!event.persisted || disposed) return;
    tabHidden = false;
    // Settings may have changed while the page was kept for Back; mount only once refreshed.
    void loadInitialSettings().then(() => {
      if (disposed) return;
      if (!hostEl?.isConnected) ensureHostMounted();
      if (isSidebarShown()) ensureSidebarIframeMounted();
    });
    void refreshZoom();
  }

  function cleanup(): void {
    if (disposed) return;
    cancelResize?.();
    disposed = true;
    machine.dispose();
    if (unloadTimer) clearTimeout(unloadTimer);
    if (repairTimer) clearTimeout(repairTimer);
    if (cmdLoadTimer) clearTimeout(cmdLoadTimer);
    if (graceCheckTimer) clearTimeout(graceCheckTimer);
    showPage();
    clearInterval(updateCheck);
    observer?.disconnect();
    dialogObserver?.disconnect();
    pageFit.hide();
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('mousedown', onMouseDown, true);
    window.removeEventListener('touchstart', onTouchStart, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('message', onWindowMessage);
    document.documentElement.removeEventListener('pointerleave', onDocumentPointerLeave);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    removeSidebarFrame();
    closeCommandBarModal(true);
    hostEl?.remove();
    hostEl = null;
    shadow = null;
    edgeEl = null;
    glassBackdropEl = null;
    panelEl = null;
    panelTintEl = null;
    iframeEl = null;
    reloadCardEl = null;
    cmdBackdropEl = null;
    cmdIframeEl = null;
    commandBarOpen = false;
    resizeEl = null;
    resizeBadgeEl = null;
    switcherHostEl?.remove();
    switcherHostEl = null;
    switcherFrameEl = null;
    switcherSession = null;
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    tabHidden = false;
    // A release this page did not hear as a keyup still shows as a move without the modifier.
    if (switcherSession && noHotkeyModifierHeld(e)) {
      sendSwitcherInput({ type: 'release' });
    }
    const unzoomedX = toUnzoomedPx(e.clientX);
    lastKnownPointerX = unzoomedX;
    if (isSidebarShown() && e.target !== hostEl) tellSidebarPointerOutside();
    if (nativeSidePanelOpen) return;
    if (machine.isOpen && Date.now() < forceOpenGraceUntil) return;
    machine.handlePointerMove(unzoomedX, e.buttons);
  };

  function handleOutsideInteraction(target: EventTarget | null, clientX: number): void {
    if (target === hostEl) return;
    const unzoomedX = toUnzoomedPx(clientX);
    lastKnownPointerX = unzoomedX;
    forceOpenGraceUntil = 0;
    if (graceCheckTimer) {
      clearTimeout(graceCheckTimer);
      graceCheckTimer = undefined;
    }
    if (machine.isOpen && !machine.isLocked && !stageExpanded) {
      machine.forceClose();
      return;
    }
    machine.handleOutsidePointerDown(unzoomedX);
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    handleOutsideInteraction(e.target, e.clientX);
  };

  const onMouseDown = (e: MouseEvent) => {
    if (!e.isTrusted) return;
    handleOutsideInteraction(e.target, e.clientX);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (!e.isTrusted) return;
    const touch = e.touches[0];
    handleOutsideInteraction(e.target, touch ? touch.clientX : settings.overlayWidthPx + 100);
  };

  const onWindowBlur = (e: Event) => {
    if (!e.isTrusted) return;
    hotkeyModifiers = 'unknown';
    if (switcherSession) {
      // A click into the switcher's own frame moves focus there, and the frame forwards input.
      setTimeout(() => {
        if (!switcherSession || document.activeElement === switcherHostEl) return;
        sendSwitcherInput({ type: 'dismiss' });
        closeTabSwitcher();
      }, 0);
    }
    // Clicking inside an embedded cross-origin webpage iframe (YouTube, Google Docs, etc.)
    // blurs the host window without firing pointerdown on it. Defer 1 tick so Chromium updates
    // document.activeElement before we check whether focus moved into Arcline's own overlay host.
    setTimeout(() => {
      if (disposed || !machine.isOpen || machine.isLocked || stageExpanded) return;
      if (document.activeElement === hostEl) return;
      if (lastKnownPointerX !== null && lastKnownPointerX <= settings.overlayWidthPx + 12) return;
      machine.forceClose();
    }, 0);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    machine.handlePointerUp(toUnzoomedPx(e.clientX));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // A page can make keyboard events of its own; only real presses may drive Arcline.
    if (!e.isTrusted) return;
    if (e.ctrlKey || e.altKey || e.metaKey) hotkeyModifiers = 'held';
    // Until the modifier goes up: after that the switch is under way and typing is the user's.
    if (switcherSession && !switcherReleaseSent) {
      const action = switcherKeyDown(e, resolveSwitcherKeys(settings.switcherKeys, IS_MAC));
      if (action) sendSwitcherInput(action);
      // Every other key is kept from the page too: with the modifier held, ⌃A or ⌃K would
      // otherwise edit the text field under the switcher.
      if (action || !/^(Control|Shift|Alt|Meta|CapsLock|Fn)$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    if (commandBarOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const ready = cmdIframeEl && framePorts.has(cmdIframeEl);
      if (e.key === 'Escape') {
        if (ready) postToCommandBar({ type: FRAME_MESSAGE.commandBarEscape });
        else closeCommandBarModal(true);
      } else if (!ready && !e.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey) {
        // Preserve ordinary typing across a cold open, never replay shortcuts or actions.
        if (e.key === 'Backspace') pendingCommandText = pendingCommandText.slice(0, -1);
        else if (e.key.length === 1) pendingCommandText += e.key;
      }
      return;
    }
    const isCommandBarPage =
      location.protocol === 'chrome-extension:' && location.pathname.endsWith('/empty-space.html');
    const customAction = matchCustomShortcut(e, settings.customShortcuts, {
      allowInInput: isCommandBarPage,
    });
    if (customAction && chrome.runtime?.id) {
      e.preventDefault();
      e.stopPropagation();
      if (customAction === 'toggleSidebar') {
        if (settings.sidebarDocked) {
          void persistSettings({ sidebarDocked: false });
          return;
        }
        if (machine.isOpen) {
          machine.forceClose();
        } else {
          tabHidden = false;
          machine.forceOpen();
        }
        return;
      }
      chrome.runtime
        .sendMessage({
          arclineTriggerCommand: CUSTOM_ACTION_COMMANDS[customAction] satisfies TriggerCommand,
        })
        .catch(debugWarn('overlay: trigger command'));
      return;
    }
    const shortcuts = settings.favoriteShortcuts;
    if (!shortcuts || Object.keys(shortcuts).length === 0) return;
    const matchedUrl = matchFavoriteShortcut(e, shortcuts, { allowInInput: isCommandBarPage });
    if (!matchedUrl || !chrome.runtime?.id) return;
    e.preventDefault();
    e.stopPropagation();
    chrome.runtime
      .sendMessage({ arclineOpenFavoriteUrl: matchedUrl })
      .catch(debugWarn('overlay: open favorite'));
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (commandBarOpen && e.isTrusted) e.stopImmediatePropagation();
    if (!e.isTrusted || !switcherModifiersReleased(e)) return;
    hotkeyModifiers = 'released';
    sendSwitcherInput({ type: 'release' });
  };

  const onDocumentPointerLeave = (e: Event) => {
    if (!e.isTrusted) return;
    machine.handleDocumentPointerLeave();
  };

  const onWindowMessage = (e: MessageEvent) => {
    if (!e.isTrusted || !EXT_ORIGIN || e.origin !== EXT_ORIGIN) return;
    if (switcherFrameEl?.contentWindow && e.source === switcherFrameEl.contentWindow) {
      const type = (e.data as { type?: string } | undefined)?.type;
      if (type === FRAME_MESSAGE.switcherReady) {
        previewRevision += 1;
        switcherFrameEl.classList.add('ready');
      } else if (type === FRAME_MESSAGE.switcherClosed) closeTabSwitcher();
      return;
    }
    const frame =
      iframeEl?.contentWindow && e.source === iframeEl.contentWindow
        ? iframeEl
        : cmdIframeEl?.contentWindow && e.source === cmdIframeEl.contentWindow
          ? cmdIframeEl
          : null;
    if (!frame) return;
    const type = (e.data as { type?: string } | null)?.type;
    if (type === FRAME_TOKEN_REQUEST) {
      void answerFrame(frame, frame === iframeEl ? 'overlay' : 'modal');
    } else if (
      type === FRAME_MESSAGE.commandBarAuthFailed ||
      type === FRAME_MESSAGE.overlayAuthFailed
    ) {
      onFrameMessage(frame, e.data);
    }
  };

  function onFrameMessage(frame: HTMLIFrameElement, data: unknown): void {
    const fromSidebar = frame === iframeEl;
    const fromCommandBar = frame === cmdIframeEl;
    const msg = data as
      | {
          type?: string;
          locked?: boolean;
          expanded?: boolean;
          pointerOutside?: boolean;
          scheme?: 'light' | 'dark';
          backdrop?: string;
        }
      | undefined;
    if (fromCommandBar && msg?.type === FRAME_MESSAGE.commandBarReady) {
      revealCommandBarFrame();
      return;
    }
    if (fromCommandBar && msg?.type === FRAME_MESSAGE.commandBarClose) {
      closeCommandBarModal();
      return;
    }
    if (fromCommandBar && msg?.type === FRAME_MESSAGE.commandBarAuthFailed) {
      closeCommandBarModal(true);
      return;
    }
    if (!fromSidebar) return;
    if (msg?.type === FRAME_MESSAGE.overlayAuthFailed) {
      // Ephemeral token expired or was lost across a Service Worker restart: remount with a fresh token
      removeSidebarFrame();
      if (!isSidebarShown()) return;
      if (overlayAuthRetries < 2) {
        overlayAuthRetries += 1;
        ensureSidebarIframeMounted();
      } else {
        showReloadNotice();
      }
      return;
    }
    if (msg?.type === FRAME_MESSAGE.overlayLock) {
      machine.setLocked(Boolean(msg.locked));
    } else if (msg?.type === FRAME_MESSAGE.overlayStage) {
      setStageExpanded(Boolean(msg.expanded));
      // While the stage covered the page, the sidebar saw every pointer move. If the pointer rests
      // off the sidebar as the stage shrinks, no page event will follow until it moves again.
      if (!msg.expanded && msg.pointerOutside) machine.handlePointerLeavePanel();
    } else if (
      msg?.type === FRAME_MESSAGE.overlayScheme &&
      (msg.scheme === 'light' || msg.scheme === 'dark')
    ) {
      if (
        !docked &&
        glassPaint &&
        typeof msg.backdrop === 'string' &&
        msg.backdrop &&
        isSafeBackdropCss(msg.backdrop)
      ) {
        glassPaint.style.background = msg.backdrop;
      }
    } else if (msg?.type === FRAME_MESSAGE.overlayReady) {
      sidebarDrawn = true;
      frame.inert = false;
      showPageWhenSettled();
    } else if (msg?.type === FRAME_MESSAGE.overlayEnter) {
      sidebarToldPointerOutside = false;
      machine.handlePointerEnterPanel();
    } else if (msg?.type === FRAME_MESSAGE.overlayLeave) {
      if (Date.now() >= forceOpenGraceUntil) {
        machine.handlePointerLeavePanel();
      }
    } else if (msg?.type === FRAME_MESSAGE.overlayClose) {
      machine.forceClose();
    } else if (msg?.type === FRAME_MESSAGE.requestMetrics) {
      overlayAuthRetries = 0;
      postHostMetrics();
    }
  }

  const HIDDEN_FRAME_KEEP_MS = 400;
  /** Tabs left recently show the sidebar at once when they come back; older ones give up its memory. */
  const DOCKED_FRAME_KEEP_MS = 3 * 60_000;

  function performTabHiddenUnload(): void {
    cancelResize?.();
    tabHidden = true;
    hotkeyModifiers = 'unknown';
    sendSwitcherInput({ type: 'dismiss' });
    closeTabSwitcher();
    if (Date.now() >= commandBarOpenGraceUntil) {
      closeCommandBarModal(true);
    }
    if (machine.isLocked) return;
    suppressStateReport = true;
    try {
      machine.forceClose();
    } finally {
      suppressStateReport = false;
    }
    if (unloadTimer) clearTimeout(unloadTimer);
    unloadTimer = setTimeout(
      () => {
        unloadTimer = undefined;
        unloadIframeIfIdle();
      },
      docked ? DOCKED_FRAME_KEEP_MS : HIDDEN_FRAME_KEEP_MS,
    );
  }

  const onVisibilityChange = () => {
    if (document.hidden) {
      performTabHiddenUnload();
    } else {
      tabHidden = false;
      if (!docked) return;
      clearTimeout(unloadTimer);
      unloadTimer = undefined;
      ensureSidebarIframeMounted();
    }
  };

  // Start up
  void bootstrapOverlay();

  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('message', onWindowMessage);
  window.addEventListener('resize', (e) => {
    if (!e.isTrusted) return;
    // A zoom resize can arrive before onZoomChange. Using the old zoom here would
    // briefly undock and destroy a live frame on the way to a large zoom factor.
    void refreshZoom();
  });
  // A pinch changes the bitmap's crop without resizing the layout viewport. Invalidate
  // even a capture spanning a complete zoom-in / zoom-out cycle.
  window.visualViewport?.addEventListener('resize', (event) => {
    if (event.isTrusted) previewRevision++;
  });
  document.addEventListener('fullscreenchange', syncDock);
  document.documentElement.addEventListener('pointerleave', onDocumentPointerLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Coalesced DOM self-repair for SPAs that rewrite documentElement children
  observer = new MutationObserver(() => {
    if (disposed || hostEl?.isConnected) return;
    if (docked && !hostEl && document.body) ensureHostMounted();
    // Before the first mount there is nothing to repair.
    if (repairTimer || !hostEl) return;
    repairTimer = setTimeout(() => {
      repairTimer = undefined;
      ensureHostMounted();
    }, 120);
  });
  observer.observe(document.documentElement, { childList: true });
  dialogObserver = new MutationObserver(() => {
    if (docked || hostEl?.popover) followModalDialog();
  });
  watchDialogs(false);

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (disposed || area !== 'local') return;
    if (changes[DOCKED_BACKGROUND_KEY])
      setDockedBackground(changes[DOCKED_BACKGROUND_KEY].newValue);
    if (!changes[SETTINGS_KEY]) return;
    cancelResize?.();
    settings = completeSettings(changes[SETTINGS_KEY].newValue as Partial<Settings> | undefined);
    machine.updateConfig(currentConfig());
    syncDock();
  });

  chrome.runtime?.onMessage?.addListener((message: unknown, _sender, sendResponse) => {
    const msg = message as
      | {
          arclineOverlay?: 'toggle' | 'open' | 'close' | 'tab-hidden';
          arclineCommandBar?: 'open' | 'toggle' | 'close';
          arclineZoom?: number;
          arclineNativeSidePanel?: boolean;
          arclineSwitcherShow?: { session?: unknown };
          arclineSwitcherClose?: { session?: unknown };
          arclinePreviewClear?: boolean;
        }
      | undefined;
    // Asked before and after a Tab Switcher preview is taken: Arcline's own sidebar, Command Bar
    // or drawn switcher list over the page would be in the picture. The list stays invisible
    // until it is drawn (`ready`), and stays drawn for its session, so "not ready after" means
    // it was not in the picture.
    if (msg?.arclinePreviewClear) {
      // A zoom can be observed between paints before the coalesced resize event arrives.
      if (window.visualViewport?.scale !== 1) {
        previewRevision++;
        sendResponse({ clear: false });
        return false;
      }
      const visible = panelEl?.isConnected && getComputedStyle(panelEl).visibility === 'visible';
      // Closing starts a fade. Until visibility changes the hover sidebar is still in the bitmap.
      const dockedRight = docked && visible ? panelEl?.getBoundingClientRect().right : undefined;
      sendResponse({
        clear:
          !firstPaint.held &&
          !machine.isOpen &&
          (docked ? dockedRight !== undefined && dockedRight > 0 : !visible) &&
          !stageExpanded &&
          !panelEl?.classList.contains('resizing') &&
          (!resizeBadgeEl || getComputedStyle(resizeBadgeEl).opacity === '0') &&
          !glassBackdropEl?.classList.contains('active') &&
          !commandBarOpen &&
          !switcherFrameEl?.classList.contains('ready'),
        dockedShare: (dockedRight ?? 0) / window.innerWidth,
        revision: `${performance.timeOrigin}/${previewRevision}`,
      });
      return false;
    }
    if (msg?.arclineSwitcherShow) {
      const session = msg.arclineSwitcherShow.session;
      sendResponse(
        typeof session === 'string' && session ? showTabSwitcher(session) : { handled: false },
      );
      return false;
    }
    if (msg?.arclineSwitcherClose) {
      const session = msg.arclineSwitcherClose.session;
      if (typeof session === 'string') closeTabSwitcher(session);
      sendResponse({ ok: true });
      return false;
    }
    if (typeof msg?.arclineNativeSidePanel === 'boolean') {
      setNativeSidePanelOpen(msg.arclineNativeSidePanel);
      sendResponse({ ok: true });
      return false;
    }
    if (typeof msg?.arclineZoom === 'number') {
      setPageZoom(msg.arclineZoom);
      sendResponse({ ok: true, zoom: pageZoom });
      return false;
    }
    if (msg?.arclineCommandBar) {
      const isEmptySpaceSelf =
        location.protocol === 'chrome-extension:' &&
        location.pathname.endsWith('/empty-space.html');
      if (isEmptySpaceSelf) {
        window.dispatchEvent(
          new CustomEvent(FRAME_MESSAGE.emptySpaceCommandBar, {
            detail: msg.arclineCommandBar,
          }),
        );
        sendResponse({ ok: true, open: msg.arclineCommandBar !== 'close' });
        return false;
      }
      if (msg.arclineCommandBar === 'close') {
        closeCommandBarModal();
      } else if (msg.arclineCommandBar === 'toggle' && commandBarOpen) {
        closeCommandBarModal();
      } else {
        openCommandBarModal();
      }
      sendResponse({ ok: true, open: commandBarOpen });
      return false;
    }
    if (!msg?.arclineOverlay) return false;
    if (msg.arclineOverlay === 'tab-hidden') {
      performTabHiddenUnload();
    } else if (docked) {
      // Already in view, and it stays.
    } else if (msg.arclineOverlay === 'open') {
      tabHidden = false;
      armForceOpenGrace(320);
      machine.forceOpen();
    } else if (msg.arclineOverlay === 'close') {
      machine.forceClose();
    } else if (machine.isOpen) {
      machine.forceClose();
    } else {
      tabHidden = false;
      machine.forceOpen();
    }
    sendResponse({ ok: true, open: isSidebarShown() });
    return false;
  });

  // Reference shadow & resizeEl so TypeScript sees active usage
  void shadow;
  void resizeEl;
})();
