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

async function verifyToken(token: string, kind: 'overlay' | 'modal'): Promise<boolean> {
  try {
    const res = (await chrome.runtime.sendMessage({
      arclineVerifyFrameToken: { token, kind },
    })) as { ok?: boolean } | undefined;
    return Boolean(res?.ok);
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
    const tried = new Set<string>();
    const pending: string[] = [];
    const rememberTried = (token: string) => {
      if (tried.size >= MAX_TRIED_TOKENS) {
        const oldest = tried.values().next().value;
        if (oldest !== undefined) tried.delete(oldest);
      }
      tried.add(token);
    };
    const finish = (allowed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      pending.length = 0;
      resolve(allowed);
    };
    const pump = () => {
      while (!settled && inFlight < MAX_IN_FLIGHT && pending.length > 0) {
        const next = pending.shift();
        if (!next) continue;
        inFlight += 1;
        void verifyToken(next, kind).then((ok) => {
          inFlight -= 1;
          if (ok) {
            finish(true);
            return;
          }
          pump();
        });
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (!e.isTrusted || e.source !== window.parent) return;
      const token = (e.data as Partial<FrameTokenMessage> | null)?.arclineFrameToken;
      if (typeof token !== 'string' || !TOKEN_RE.test(token) || tried.has(token)) return;
      if (pending.length >= MAX_PENDING_TOKENS) return;
      rememberTried(token);
      pending.push(token);
      pump();
    };
    const timer = setTimeout(() => finish(false), TOKEN_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: FRAME_TOKEN_REQUEST }, '*');
  });
}
