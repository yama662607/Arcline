import { debugWarn } from '../shared/debug-log';

const FRAME_TOKEN_TTL_MS = 10 * 60 * 1000;
const FRAME_TOKENS_SESSION_KEY = 'arcline:frameTokens';

export type FrameKind = 'overlay' | 'modal';

interface FrameTokenEntry {
  kind: FrameKind;
  tabId: number;
  expiresAt: number;
}

const issuedFrameTokens = new Map<string, FrameTokenEntry>();
let frameTokensHydrated = false;
let pending = Promise.resolve();

function pruneExpiredFrameTokens(now: number): void {
  for (const [token, entry] of issuedFrameTokens) {
    if (entry.expiresAt <= now) issuedFrameTokens.delete(token);
  }
}

async function persistFrameTokens(): Promise<boolean> {
  try {
    const obj: Record<string, FrameTokenEntry> = {};
    for (const [token, entry] of issuedFrameTokens) {
      obj[token] = entry;
    }
    await chrome.storage.session.set({ [FRAME_TOKENS_SESSION_KEY]: obj });
    return true;
  } catch (err) {
    debugWarn('frame-tokens: persist')(err);
    return false;
  }
}

// Each write replaces the whole snapshot. A later write must not include a token whose
// registration is still pending, or put a consumed token back after a successful check.
function withTokens<T>(change: (now: number) => Promise<T>): Promise<T> {
  const task = pending.then(async () => {
    if (!frameTokensHydrated) {
      const stored = await chrome.storage.session.get(FRAME_TOKENS_SESSION_KEY);
      const entries = stored[FRAME_TOKENS_SESSION_KEY] as
        | Record<string, FrameTokenEntry>
        | undefined;
      for (const [token, entry] of Object.entries(entries ?? {})) {
        if (entry && entry.expiresAt > Date.now()) issuedFrameTokens.set(token, entry);
      }
      frameTokensHydrated = true;
    }
    const now = Date.now();
    pruneExpiredFrameTokens(now);
    return change(now);
  });
  pending = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

export function issueFrameToken(kind: FrameKind, tabId: number): Promise<string> {
  return withTokens(async (now) => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    issuedFrameTokens.set(token, { kind, tabId, expiresAt: now + FRAME_TOKEN_TTL_MS });
    if (!(await persistFrameTokens())) {
      issuedFrameTokens.delete(token);
      throw new Error('Frame token could not be registered');
    }
    return token;
  });
}

export function verifyFrameToken(
  token: string,
  kind: FrameKind,
  tabId: number | undefined,
): Promise<boolean> {
  return withTokens(async () => {
    const entry = issuedFrameTokens.get(token);
    if (!entry || entry.kind !== kind || tabId === undefined || entry.tabId !== tabId) return false;
    issuedFrameTokens.delete(token);
    // The worker can restart immediately after this reply and hydrate from the saved map.
    return persistFrameTokens();
  }).catch((error) => {
    debugWarn('frame-tokens: verify')(error);
    return false;
  });
}
