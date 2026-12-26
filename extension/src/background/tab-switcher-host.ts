import { debugWarn } from '../shared/debug-log';
import {
  centerOver,
  initialSwitcherState,
  isSwitcherInput,
  reduceSwitcher,
  selectedSwitcherTab,
  type SwitcherEvent,
  type SwitcherFromView,
  type SwitcherInput,
  type SwitcherOutcome,
  type SwitcherState,
  type SwitcherSurface,
  type SwitcherToView,
  stepSwitcherIndex,
  switcherWindowSize,
  TAB_SWITCHER_PORT,
  type TabSwitcherResponse,
} from '../core/tab-switcher';

/**
 * The hotkey tab switcher ("Open the Arcline Tab Switcher"), Arc's Ctrl+Tab. The hotkey can be
 * any extension shortcut; Brave and Chrome on macOS also accept Ctrl+Tab when it is set through
 * the shortcuts page's internal API (the page itself refuses Tab).
 *
 * The Service Worker owns the one copy of the switcher state (see `reduceSwitcher`). Every input
 * comes here, whatever delivered it: further presses arrive as browser commands, and the page or
 * the switcher view forwards key presses and the release of the modifier. The view only draws.
 *
 * Where the view appears: when the page under the hotkey has keyboard focus, its content script
 * mounts the view in an extension frame centered in the page (no window frame; the page cannot
 * read the frame, so other tabs' titles stay out of its reach). Elsewhere (internal pages, PDFs,
 * the address bar) it opens in a small window centered on the browser window.
 */

interface Session {
  id: string;
  createdAt: number;
  originWindowId?: number;
  originTabId?: number;
  /** `null` until the page under the hotkey answered whether it can show the view. */
  surface: SwitcherSurface | null;
  hostWindowId?: number;
  port?: chrome.runtime.Port;
  connectedAt?: number;
  list: Promise<TabSwitcherResponse>;
  state: SwitcherState;
  ended: boolean;
}

/** Why a session ended. Read by `scripts/real-keys/run.mjs` to explain a failed scenario. */
export type SwitcherEndReason =
  | 'outcome'
  | 'dismiss'
  | 'view-closed'
  | 'connect-timeout'
  | 'replaced'
  | 'no-origin'
  | 'incognito'
  | 'list-failed'
  | 'open-failed'
  /** ⌫ on the tab the switcher was drawn in: it closed with that tab. */
  | 'closed-origin';

export interface SwitcherSessionSummary {
  surface: SwitcherSurface | null;
  /** Milliseconds from the hotkey to the view connecting; null if it never did. */
  connectedMs: number | null;
  outcome: SwitcherOutcome['type'];
  reason: SwitcherEndReason;
  ms: number;
}

export interface TabSwitcherHostDeps {
  buildList(windowId: number, direction: 1 | -1): Promise<TabSwitcherResponse>;
  onEnded?(summary: SwitcherSessionSummary): void;
  /**
   * Runs as a session opens, before the page is told to show the list (awaited at most
   * BEFORE_SHOW_MAX_MS): the last moment the page is on screen without it.
   */
  beforeShow?(origin: chrome.tabs.Tab & { id: number; windowId: number }): Promise<void>;
  /** Closes a tab the way Arcline does elsewhere (the tab taking its place stays in its Space). */
  closeTab(windowId: number, tabId: number): Promise<void>;
}

const BEFORE_SHOW_MAX_MS = 150;

/** A view that never connects (its frame or window failed) must not swallow later presses. */
const CONNECT_TIMEOUT_MS = 3000;
/** A frame view normally connects within ~20 ms of being mounted. */
const FRAME_CONNECT_TIMEOUT_MS = 2000;
/**
 * The release of the modifier reaches the Service Worker through the page (renderer, content
 * script, message), a longer path than a browser command takes. Waiting this long before acting
 * on a release lets a press made just before it land first.
 */
const RELEASE_SETTLE_MS = 40;

const VIEW_PATH = 'tab-switcher.html';

/** Incognito tabs must not appear in a view the regular profile renders: cycle like the browser. */
async function cycleInTabStrip(tab: chrome.tabs.Tab, delta: number): Promise<void> {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId });
  const i = tabs.findIndex((t) => t.id === tab.id);
  const next = tabs[stepSwitcherIndex(Math.max(0, i), delta, tabs.length)];
  if (next?.id !== undefined) await chrome.tabs.update(next.id, { active: true });
}

async function activeTabOfLastFocusedWindow(): Promise<chrome.tabs.Tab | undefined> {
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  const [active] = await chrome.tabs.query({ active: true, windowId: win.id });
  return active;
}

export function createTabSwitcherHost(deps: TabSwitcherHostDeps) {
  let session: Session | null = null;

  function sendToView(s: Session, message: SwitcherToView): void {
    try {
      s.port?.postMessage(message);
    } catch {
      // The view went away; its disconnect ends the session.
    }
  }

  function render(s: Session): void {
    const { rows, row, col, accentHex } = s.state;
    if (rows) sendToView(s, { type: 'render', rows, row, col, accentHex });
  }

  function closePageFrame(s: Session): void {
    if (s.originTabId === undefined) return;
    chrome.tabs
      .sendMessage(s.originTabId, { arclineSwitcherClose: { session: s.id } })
      .catch(() => undefined);
  }

  /** `refocus`: give focus back to the browser window (not when the user clicked elsewhere). */
  async function end(
    s: Session,
    outcome: SwitcherOutcome,
    refocus: boolean,
    reason: SwitcherEndReason,
  ): Promise<void> {
    if (s.ended) return;
    s.ended = true;
    if (session === s) session = null;
    deps.onEnded?.({
      surface: s.surface,
      connectedMs: s.connectedAt === undefined ? null : s.connectedAt - s.createdAt,
      outcome: outcome.type,
      reason,
      ms: Date.now() - s.createdAt,
    });
    if (s.surface === 'frame') closePageFrame(s);
    if (outcome.type === 'switch') {
      const tab = await chrome.tabs.get(outcome.tabId).catch(() => undefined);
      // The tab may have closed or moved to another window while the switcher was open.
      if (tab?.id !== undefined && tab.windowId === s.originWindowId) {
        await chrome.tabs.update(tab.id, { active: true }).catch(debugWarn('switcher: activate'));
      }
    }
    if (s.surface === 'window') {
      if (refocus && s.originWindowId !== undefined) {
        await chrome.windows
          .update(s.originWindowId, { focused: true })
          .catch(debugWarn('switcher: focus origin'));
      }
      if (s.hostWindowId !== undefined) {
        await chrome.windows.remove(s.hostWindowId).catch(() => undefined);
      }
    }
    s.port?.disconnect();
  }

  function apply(s: Session, event: SwitcherEvent): void {
    if (s.ended) return;
    s.state = reduceSwitcher(s.state, event);
    if (s.state.outcome) void end(s, s.state.outcome, true, 'outcome');
    else render(s);
  }

  /** ⌫ or Delete: closes the selected tab and keeps the switcher open on the cards left. */
  function closeSelected(s: Session): void {
    if (s.ended) return;
    const tabId = selectedSwitcherTab(s.state);
    const windowId = s.originWindowId;
    if (tabId === undefined || windowId === undefined) return;
    const close = () => deps.closeTab(windowId, tabId).catch(debugWarn('switcher: close tab'));
    // The list drawn inside that very tab goes with it: close the switcher first.
    if (s.surface === 'frame' && tabId === s.originTabId) {
      void end(s, { type: 'cancel' }, false, 'closed-origin').then(close);
      return;
    }
    apply(s, { type: 'closed', tabId });
    void close();
  }

  function input(s: Session, inp: SwitcherInput): void {
    if (inp.type === 'frameClick') {
      if (s.surface === 'frame') sendToView(s, inp);
    } else if (inp.type === 'release') {
      setTimeout(() => apply(s, { type: 'commit' }), RELEASE_SETTLE_MS);
    } else if (inp.type === 'dismiss') {
      void end(s, { type: 'cancel' }, false, 'dismiss');
    } else if (inp.type === 'close') {
      closeSelected(s);
    } else {
      apply(s, inp);
    }
  }

  async function openWindow(s: Session): Promise<void> {
    if (s.originWindowId === undefined) return;
    const [data, origin] = await Promise.all([s.list, chrome.windows.get(s.originWindowId)]);
    if (s.ended) return;
    const bounds = centerOver(
      {
        left: origin.left ?? 0,
        top: origin.top ?? 0,
        width: origin.width ?? 1280,
        height: origin.height ?? 800,
      },
      switcherWindowSize(
        Math.max(0, ...data.rows.map((r) => r.items.length)),
        data.rows.filter((r) => r.kind === 'space').length,
        { width: origin.width ?? 1280, height: origin.height ?? 800 },
      ),
    );
    const view = {
      url: chrome.runtime.getURL(`${VIEW_PATH}?surface=window#${s.id}`),
      type: 'popup' as const,
      focused: true,
    };
    // The browser refuses a place that is mostly off screen (its own window dragged past the
    // edge). Keep the size and let it choose the place, rather than show nothing.
    const win = await chrome.windows.create({ ...view, ...bounds }).catch((err: unknown) => {
      debugWarn('switcher: window bounds')(err);
      return chrome.windows.create({ ...view, width: bounds.width, height: bounds.height });
    });
    s.hostWindowId = win?.id;
    if (s.ended && win?.id !== undefined) {
      await chrome.windows.remove(win.id).catch(() => undefined);
      return;
    }
    // A window whose view never connects (closed at once, failed to load) must not stay up or
    // swallow the next press.
    setTimeout(() => {
      if (!s.port) void end(s, { type: 'cancel' }, false, 'connect-timeout');
    }, CONNECT_TIMEOUT_MS);
  }

  function start(direction: 1 | -1, tab: chrome.tabs.Tab | undefined): void {
    if (tab?.incognito) {
      void cycleInTabStrip(tab, direction).catch(debugWarn('switcher: incognito cycle'));
      return;
    }
    let resolveList: (data: TabSwitcherResponse) => void = () => undefined;
    const s: Session = {
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      originWindowId: tab?.windowId,
      originTabId: tab?.id,
      surface: null,
      list: new Promise((resolve) => {
        resolveList = resolve;
      }),
      state: initialSwitcherState(),
      ended: false,
    };
    // Claimed synchronously, so a second press before anything below resolves steps this session
    // instead of opening another.
    session = s;
    void (async () => {
      // Brave can leave `tab` out of onCommand; look the active tab up instead.
      const origin = tab ?? (await activeTabOfLastFocusedWindow());
      const viewUrl = chrome.runtime.getURL(VIEW_PATH);
      if (
        origin?.id === undefined ||
        origin.windowId === undefined ||
        // A press inside a switcher window that is closing: there is no tab list to show there.
        (origin.url ?? origin.pendingUrl ?? '').startsWith(viewUrl)
      ) {
        await end(s, { type: 'cancel' }, false, 'no-origin');
        return;
      }
      s.originWindowId = origin.windowId;
      s.originTabId = origin.id;
      if (origin.incognito) {
        await end(s, { type: 'cancel' }, false, 'incognito');
        let delta: number = direction;
        for (const m of s.state.pendingMoves) if (m.type !== 'move') delta += m.delta;
        await cycleInTabStrip(origin, delta);
        return;
      }
      if (s.ended) return;
      void deps
        .buildList(origin.windowId, direction)
        .then((data) => {
          resolveList(data);
          apply(s, { type: 'loaded', data });
        })
        .catch((err: unknown) => {
          debugWarn('switcher: list')(err);
          void end(s, { type: 'cancel' }, false, 'list-failed');
        });
      if (deps.beforeShow) {
        const id = origin.id;
        const windowId = origin.windowId;
        await Promise.race([
          deps.beforeShow({ ...origin, id, windowId }).catch(debugWarn('switcher: before show')),
          new Promise((resolve) => setTimeout(resolve, BEFORE_SHOW_MAX_MS)),
        ]);
        if (s.ended) return;
      }
      const shown = (await chrome.tabs
        .sendMessage(origin.id, { arclineSwitcherShow: { session: s.id } })
        // Internal pages, PDFs and the Web Store run no content script.
        .catch(() => undefined)) as { handled?: boolean; released?: boolean } | undefined;
      if (shown?.handled) {
        s.surface = 'frame';
        if (s.ended) closePageFrame(s);
        // The modifier was already up when the page heard about the hotkey: a quick tap.
        else if (shown.released) input(s, { type: 'release' });
        // A frame that never connects (the page navigated, the frame was blocked) must not leave
        // a session that swallows the next press.
        else {
          setTimeout(() => {
            if (!s.port) void end(s, { type: 'cancel' }, false, 'connect-timeout');
          }, FRAME_CONNECT_TIMEOUT_MS);
        }
        return;
      }
      if (s.ended) return;
      s.surface = 'window';
      await openWindow(s);
    })().catch((err: unknown) => {
      debugWarn('switcher: open')(err);
      void end(s, { type: 'cancel' }, false, 'open-failed');
    });
  }

  function onCommand(direction: 1 | -1, tab: chrome.tabs.Tab | undefined): void {
    const live = session;
    if (live && !live.ended) {
      const from = tab?.windowId;
      const fromThisSwitcher =
        from === undefined ||
        // The first press came without a tab and its window is still being looked up.
        live.originWindowId === undefined ||
        from === live.originWindowId ||
        from === live.hostWindowId ||
        // The switcher window is being created; a press from it does not know its id yet.
        (live.surface === 'window' && live.hostWindowId === undefined);
      const stale = !live.port && Date.now() - live.createdAt > CONNECT_TIMEOUT_MS;
      if (fromThisSwitcher && !stale) {
        apply(live, { type: 'advance', delta: direction });
        return;
      }
      // A press in another browser window starts over there.
      void end(live, { type: 'cancel' }, false, 'replaced');
    }
    start(direction, tab);
  }

  /** Input from the content script of the page under the switcher. */
  function onPageInput(
    payload: { session: string; input: SwitcherInput },
    sender: chrome.runtime.MessageSender,
  ): { ok: boolean } {
    const s = session;
    if (!s || s.ended || s.id !== payload.session || sender.tab?.id !== s.originTabId) {
      return { ok: false };
    }
    input(s, payload.input);
    return { ok: true };
  }

  function onConnect(port: chrome.runtime.Port): boolean {
    if (port.name !== TAB_SWITCHER_PORT) return false;
    let claimed: Session | null = null;
    port.onMessage.addListener((msg: SwitcherFromView) => {
      if (!claimed) {
        const s = session;
        const fromView = port.sender?.url?.startsWith(chrome.runtime.getURL(VIEW_PATH)) ?? false;
        const fromOrigin = port.sender?.tab?.id === s?.originTabId;
        if (
          msg?.type !== 'hello' ||
          !s ||
          s.ended ||
          s.port ||
          msg.session !== s.id ||
          !fromView ||
          // A frame view lives in the page under the hotkey; a window view never does.
          (s.surface === 'window' ? fromOrigin : !fromOrigin)
        ) {
          port.disconnect();
          return;
        }
        claimed = s;
        s.port = port;
        s.connectedAt = Date.now();
        render(s);
        return;
      }
      if (msg?.type === 'input' && isSwitcherInput(msg.input)) {
        input(claimed, msg.input);
      }
    });
    // The window was closed, the page navigated, or the Service Worker is going away.
    port.onDisconnect.addListener(() => {
      if (claimed) void end(claimed, { type: 'cancel' }, false, 'view-closed');
    });
    return true;
  }

  /** A session is open: its list may be on screen. */
  const isOpen = (): boolean => session !== null && !session.ended;

  return { onCommand, onConnect, onPageInput, isOpen };
}
