import { debugWarn } from '../shared/debug-log';

type PanelMode = 'closed' | 'docked' | 'auto-fallback';

const MODES = 'arcline:sidePanelModes';
const SUMMARY = 'arcline:sidePanelMode';

export function createNativeSidePanels() {
  const ports = new Map<chrome.runtime.Port, number>();
  const modes = new Map<number, Exclude<PanelMode, 'closed'>>();
  const pending = new Map<number, { until: number; requestId: string }>();
  const closing = new Map<number, { done: Promise<void>; cancel?: AbortController }>();

  // A mode is only meaningful in the window that opened the panel. Keep the old key for
  // diagnostics, but never use its browser-wide value to decide what to close.
  const persist = () => {
    const summary = [...modes.values()].includes('auto-fallback')
      ? 'auto-fallback'
      : modes.size
        ? 'docked'
        : 'closed';
    void chrome.storage.session
      ?.set({ [SUMMARY]: summary, [MODES]: Object.fromEntries(modes) })
      .catch(debugWarn('panels: save modes'));
  };
  let starting: Set<number> | undefined = new Set();
  const ready = (async () => {
    const saved = (
      await chrome.storage.session?.get(MODES).catch(debugWarn('panels: read modes'))
    )?.[MODES];
    if (saved && typeof saved === 'object') {
      for (const [key, value] of Object.entries(saved)) {
        const id = Number(key);
        if (
          Number.isSafeInteger(id) &&
          id > 0 &&
          !starting?.has(id) &&
          (value === 'docked' || value === 'auto-fallback')
        )
          modes.set(id, value);
      }
    }
    if (starting?.size) persist();
    starting = undefined;
  })();

  const isOpen = (windowId?: number) => {
    for (const id of ports.values()) if (id === windowId) return true;
    return false;
  };

  const setMode = (id: number, mode: PanelMode) => {
    if (mode === 'closed') pending.delete(id);
    if (!starting && (modes.get(id) ?? 'closed') === mode) return;
    if (mode === 'closed') modes.delete(id);
    else modes.set(id, mode);
    if (starting) starting.add(id);
    else persist();
  };
  const isFallback = (id: number) => {
    const request = pending.get(id);
    if (request && Date.now() >= request.until && !isOpen(id)) setMode(id, 'closed');
    return modes.get(id) === 'auto-fallback';
  };
  const canOpen = (id: number) =>
    !isOpen(id) && !closing.has(id) && Date.now() >= (pending.get(id)?.until ?? 0);

  const retain = (id: number) => {
    // Only a navigation handoff is reversible. An explicit user close always wins.
    const handoff = closing.get(id);
    if (!handoff?.cancel) return;
    handoff.cancel.abort();
    closing.delete(id);
    if (isOpen(id)) broadcast(id);
  };
  const requested = (id: number, mode: Exclude<PanelMode, 'closed'>) => {
    retain(id);
    const requestId = crypto.randomUUID();
    if (mode === 'auto-fallback' && !isOpen(id))
      pending.set(id, { until: Date.now() + 2500, requestId });
    else pending.delete(id);
    setMode(id, mode);
    return requestId;
  };

  const broadcast = (id: number) => {
    void chrome.tabs
      .query({ windowId: id })
      .then((tabs) => {
        const open = isOpen(id);
        for (const tab of tabs) {
          if (tab.id !== undefined) {
            void chrome.tabs
              .sendMessage(tab.id, { arclineNativeSidePanel: open })
              .catch(debugWarn('panels: notify tab'));
          }
        }
      })
      .catch(debugWarn('panels: query tabs'));
  };

  const connect = (port: chrome.runtime.Port) => {
    if (
      port.name !== 'arcline:native-sidepanel' ||
      port.sender?.url !== chrome.runtime.getURL('sidepanel.html') ||
      (port.sender.id && port.sender.id !== chrome.runtime.id)
    )
      return;
    let disconnected = false;
    port.onMessage.addListener((msg: unknown) => {
      const data = msg as { type?: string; windowId?: number } | null;
      const id = data?.windowId;
      if (
        disconnected ||
        ports.has(port) ||
        data?.type !== 'arcline:native-sidepanel-window' ||
        typeof id !== 'number' ||
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        (port.sender?.tab && port.sender.tab.windowId !== id)
      )
        return;
      const request = pending.get(id);
      if (request && Date.now() >= request.until) setMode(id, 'closed');
      ports.set(port, id);
      pending.delete(id);
      if (closing.has(id)) return;
      void ready.then(() => {
        if (ports.has(port) && !modes.has(id)) setMode(id, 'docked');
      });
      broadcast(id);
    });
    port.onDisconnect.addListener(() => {
      disconnected = true;
      const id = ports.get(port);
      ports.delete(port);
      if (id !== undefined && !isOpen(id)) {
        setMode(id, 'closed');
        broadcast(id);
      }
    });
  };

  const closeWindow = async (windowId: number, cancel?: AbortSignal) => {
    // Let Brave animate the matching document shut. A port without an identity may belong
    // to a different window, and disabling the extension's panel would close all windows.
    // A quick return can beat the initial port handshake. Closing before that handshake
    // can make the late panel look like a fresh manual dock and hide the restored overlay.
    const deadline = pending.get(windowId)?.until ?? 0;
    while (
      !cancel?.aborted &&
      !isOpen(windowId) &&
      pending.has(windowId) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (cancel?.aborted) return;
    const targets = [...ports].filter(([, id]) => id === windowId).map(([port]) => port);
    for (const port of targets) {
      try {
        port.postMessage({ type: 'arcline:close-sidepanel' });
      } catch {
        // A disconnect can race the command.
      }
    }
    const waiting = () => targets.some((port) => ports.has(port));
    const until = Date.now() + 360;
    while (!cancel?.aborted && waiting() && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (cancel?.aborted) return;
    if ((!targets.length || waiting()) && typeof chrome.sidePanel.close === 'function') {
      await chrome.sidePanel
        .close({ windowId })
        .then(() => {
          for (const port of targets) ports.delete(port);
        })
        .catch(debugWarn('panels: close window'));
    }
    if (!isOpen(windowId)) {
      setMode(windowId, 'closed');
      broadcast(windowId);
    }
  };

  const close = (id: number, automatic = false) => {
    const existing = closing.get(id);
    if (existing) return existing.done;
    const cancel = automatic ? new AbortController() : undefined;
    const done = closeWindow(id, cancel?.signal).finally(() => {
      if (closing.get(id)?.done === done) closing.delete(id);
    });
    closing.set(id, { done, cancel });
    return done;
  };

  const forget = (id: number) => {
    closing.get(id)?.cancel?.abort();
    closing.delete(id);
    for (const [port, windowId] of ports) if (windowId === id) ports.delete(port);
    setMode(id, 'closed');
  };
  const failed = (id: number, requestId: string) => {
    if (pending.get(id)?.requestId === requestId && !isOpen(id)) setMode(id, 'closed');
  };
  return {
    ready,
    restoring: () => Boolean(starting),
    isOpen,
    isFallback,
    canOpen,
    requested,
    retain,
    connect,
    close,
    forget,
    failed,
    broadcast,
  };
}
