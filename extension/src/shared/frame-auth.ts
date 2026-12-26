/**
 * Frame authentication for extension pages exposed via `web_accessible_resources`.
 * Prevents arbitrary websites from framing `sidepanel.html?mode=overlay` or
 * `command-bar.html` for clickjacking or state/theme leakage.
 *
 * The frame asks the content script that made it for a token and shows nothing without a valid one.
 * The token travels in a message addressed to the frame: in the frame's URL the page could read it.
 */
export const FRAME_TOKEN_REQUEST = 'arcline:request-token';
export interface FrameTokenMessage {
  arclineFrameToken: string | null;
}

const TOKEN_RE = /^[0-9a-f]{32}$/i;
/** The content script answers at once, or after waking the Service Worker twice. */
const TOKEN_TIMEOUT_MS = 5000;
const MAX_TRIED_TOKENS = 128;
const MAX_IN_FLIGHT = 2;
const MAX_PENDING_TOKENS = 64;
const MAX_REISSUES = 2;

// Page code shares the content script's WindowProxy and origin. Only the port delivered
// with the verified token identifies the host, in both directions.
let hostPort: MessagePort | undefined;

export function postToHost(message: { type: string; [key: string]: unknown }): void {
  hostPort?.postMessage(message);
}

export function listenToHost(listener: (event: MessageEvent) => void): () => void {
  const port = hostPort;
  port?.addEventListener('message', listener);
  return () => port?.removeEventListener('message', listener);
}

async function verifyToken(token: string, kind: 'overlay' | 'modal'): Promise<boolean> {
  try {
    const res = (await chrome.runtime.sendMessage({
      arclineVerifyFrameToken: { token, kind },
    })) as { ok?: boolean } | undefined;
    return res?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Waits for a valid frame token from the content script. Invalid or spoofed messages from the
 * hosting page are ignored so a page cannot kill the frame by winning the postMessage race.
 * Bounds tracked tokens and concurrent SW checks so a flood cannot exhaust memory or IPC.
 */
export async function verifyFramedAccess(kind: 'overlay' | 'modal'): Promise<boolean> {
  if (window.top === window) return true;
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return false;
  return new Promise((resolve) => {
    let settled = false;
    let inFlight = 0;
    let overflow = false;
    let reissues = 0;
    const tried = new Set<string>();
    const pending: { token: string; port: MessagePort }[] = [];
    const request = () => window.parent.postMessage({ type: FRAME_TOKEN_REQUEST }, '*');
    const finish = (port?: MessagePort) => {
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      for (const item of pending) item.port.close();
      pending.length = 0;
      hostPort = port;
      port?.start();
      resolve(Boolean(port));
    };
    const pump = () => {
      while (inFlight < MAX_IN_FLIGHT && pending.length > 0) {
        const next = pending.shift();
        if (!next) continue;
        inFlight += 1;
        void verifyToken(next.token, kind).then((ok) => {
          inFlight -= 1;
          if (!settled && ok) return finish(next.port);
          next.port.close();
          if (!settled) pump();
        });
      }
      if (inFlight !== 0) return;
      if (tried.size >= MAX_TRIED_TOKENS) return finish();
      // The genuine answer could have been displaced in the middle of a burst.
      if (overflow && reissues < MAX_REISSUES) {
        overflow = false;
        reissues += 1;
        request();
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (!e.isTrusted || e.source !== window.parent) return;
      const token = (e.data as Partial<FrameTokenMessage> | null)?.arclineFrameToken;
      const port = e.ports[0];
      if (!port || typeof token !== 'string' || !TOKEN_RE.test(token)) return;
      if (tried.has(token)) {
        port.close();
        return;
      }
      // Retain the newest reply without increasing the burst or lifetime IPC budget.
      if (pending.length >= MAX_PENDING_TOKENS || tried.size >= MAX_TRIED_TOKENS) {
        const dropped = pending.pop();
        if (!dropped) {
          port.close();
          return;
        }
        dropped.port.close();
        tried.delete(dropped.token);
        overflow = true;
      }
      tried.add(token);
      pending.push({ token, port });
      pump();
    };
    const timer = setTimeout(finish, TOKEN_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    request();
  });
}
