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
let frameTokensHydrationPromise: Promise<void> | null = null;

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

async function ensureFrameTokensHydrated(): Promise<void> {
  if (frameTokensHydrated) return;
  if (!frameTokensHydrationPromise) {
    frameTokensHydrationPromise = (async () => {
      try {
        const stored = await chrome.storage.session?.get?.(FRAME_TOKENS_SESSION_KEY);
        const map = stored?.[FRAME_TOKENS_SESSION_KEY] as
          | Record<string, FrameTokenEntry>
          | undefined;
        if (map && typeof map === 'object') {
          const now = Date.now();
          for (const [token, entry] of Object.entries(map)) {
            if (entry && entry.expiresAt > now && !issuedFrameTokens.has(token)) {
              issuedFrameTokens.set(token, entry);
            }
          }
        }
      } catch (err) {
        debugWarn('frame-tokens: hydrate')(err);
      } finally {
        frameTokensHydrated = true;
      }
    })();
  }
  await frameTokensHydrationPromise;
}

export async function issueFrameToken(kind: FrameKind, tabId: number): Promise<string> {
  await ensureFrameTokensHydrated();
  const now = Date.now();
  pruneExpiredFrameTokens(now);
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  issuedFrameTokens.set(token, { kind, tabId, expiresAt: now + FRAME_TOKEN_TTL_MS });
  if (!(await persistFrameTokens())) {
    issuedFrameTokens.delete(token);
    throw new Error('Frame token could not be registered');
  }
  return token;
}

export async function verifyFrameToken(
  token: string,
  kind: FrameKind,
  tabId: number | undefined,
): Promise<boolean> {
  await ensureFrameTokensHydrated();
  const now = Date.now();
  pruneExpiredFrameTokens(now);
  const entry = issuedFrameTokens.get(token);
  if (!entry || entry.kind !== kind || entry.expiresAt <= now) return false;
  if (tabId === undefined || entry.tabId !== tabId) return false;
  // Claim before yielding so concurrent verifications cannot both succeed.
  issuedFrameTokens.delete(token);
  // The worker can restart immediately after this reply and hydrate from the saved map.
  return persistFrameTokens();
}
