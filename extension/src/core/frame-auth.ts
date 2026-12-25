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
 */
export async function verifyFramedAccess(kind: 'overlay' | 'modal'): Promise<boolean> {
  if (window.top === window) return true;
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return false;
  return new Promise((resolve) => {
    let settled = false;
    const tried = new Set<string>();
    const finish = (allowed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(allowed);
    };
    const onMessage = (e: MessageEvent) => {
      if (!e.isTrusted || e.source !== window.parent) return;
      const token = (e.data as Partial<FrameTokenMessage> | null)?.arclineFrameToken;
      if (typeof token !== 'string' || !TOKEN_RE.test(token) || tried.has(token)) return;
      tried.add(token);
      void verifyToken(token, kind).then((ok) => {
        if (ok) finish(true);
      });
    };
    const timer = setTimeout(() => finish(false), TOKEN_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: FRAME_TOKEN_REQUEST }, '*');
  });
}
