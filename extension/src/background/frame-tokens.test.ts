import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let tokens: typeof import('./frame-tokens');
beforeEach(async () => {
  vi.resetModules();
  tokens = await import('./frame-tokens');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('requires the issuing tab and kind, and consumes a token exactly once', async () => {
  const { issueFrameToken, verifyFrameToken } = tokens;
  const stored: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      session: {
        get: async () => stored,
        set: async (entries: Record<string, unknown>) => Object.assign(stored, entries),
      },
    },
  });
  vi.useFakeTimers();
  const token = await issueFrameToken('modal', 7);
  expect(await verifyFrameToken(token, 'overlay', 7)).toBe(false);
  expect(await verifyFrameToken(token, 'modal', 8)).toBe(false);
  expect(await verifyFrameToken(token, 'modal', undefined)).toBe(false);
  expect(
    await Promise.all([verifyFrameToken(token, 'modal', 7), verifyFrameToken(token, 'modal', 7)]),
  ).toEqual([true, false]);
  expect(stored['arcline:frameTokens']).toEqual({});
  const expired = await issueFrameToken('overlay', 9);
  vi.advanceTimersByTime(10 * 60 * 1000);
  expect(await verifyFrameToken(expired, 'overlay', 9)).toBe(false);
});

it('never grants access if consuming the token could not be committed across a worker restart', async () => {
  const { issueFrameToken, verifyFrameToken } = tokens;
  const stored: Record<string, unknown> = {};
  const set = vi.fn(async (entries: Record<string, unknown>) => Object.assign(stored, entries));
  vi.stubGlobal('chrome', { storage: { session: { get: async () => stored, set } } });
  const token = await issueFrameToken('overlay', 11);
  set.mockRejectedValueOnce(new Error('session full'));
  expect(await verifyFrameToken(token, 'overlay', 11)).toBe(false);
  // On restart only an unconsumed token may still be there. Even then at most one grant is possible.
  vi.resetModules();
  const restarted = await import('./frame-tokens');
  expect(await restarted.verifyFrameToken(token, 'overlay', 11)).toBe(true);
  vi.resetModules();
  const again = await import('./frame-tokens');
  expect(await again.verifyFrameToken(token, 'overlay', 11)).toBe(false);
});

it('rejects issuance if registration fails and cannot accept that token from memory', async () => {
  const { issueFrameToken, verifyFrameToken } = tokens;
  const set = vi.fn(async (_items: Record<string, Record<string, unknown>>) => {});
  set.mockRejectedValueOnce(new Error('session full'));
  vi.stubGlobal('chrome', { storage: { session: { get: async () => ({}), set } } });
  await expect(issueFrameToken('modal', 10)).rejects.toThrow('could not be registered');
  const attempted = Object.keys(set.mock.calls[0]?.[0]?.['arcline:frameTokens'] ?? {})[0];
  if (!attempted) throw new Error('No attempted registration');
  expect(await verifyFrameToken(attempted, 'modal', 10)).toBe(false);
});

it('a concurrent registration cannot persist a failed issue across a worker restart', async () => {
  const stored: Record<string, Record<string, unknown>> = {};
  const set = vi.fn(async (entries: typeof stored) => Object.assign(stored, entries));
  set.mockRejectedValueOnce(new Error('session full'));
  vi.stubGlobal('chrome', { storage: { session: { get: async () => stored, set } } });
  const [failed, issued] = await Promise.allSettled([
    tokens.issueFrameToken('modal', 9),
    tokens.issueFrameToken('overlay', 10),
  ]);
  expect(failed.status).toBe('rejected');
  if (issued.status !== 'fulfilled') throw issued.reason;
  const attempted = Object.keys(set.mock.calls[0]?.[0]?.['arcline:frameTokens'] ?? {})[0];
  if (!attempted) throw new Error('No attempted registration');
  vi.resetModules();
  const restarted = await import('./frame-tokens');
  expect(await restarted.verifyFrameToken(attempted, 'modal', 9)).toBe(false);
  expect(await restarted.verifyFrameToken(issued.value, 'overlay', 10)).toBe(true);
});

it('keeps the stored snapshot intact while hydration is unavailable and retries it', async () => {
  const token = 'a'.repeat(32);
  const get = vi.fn(async () => ({
    'arcline:frameTokens': { [token]: { kind: 'modal', tabId: 2, expiresAt: Date.now() + 60_000 } },
  }));
  get
    .mockRejectedValueOnce(new Error('not available'))
    .mockRejectedValueOnce(new Error('not available'));
  const set = vi.fn(async () => {});
  vi.stubGlobal('chrome', { storage: { session: { get, set } } });
  await expect(tokens.issueFrameToken('modal', 2)).rejects.toThrow('not available');
  expect(await tokens.verifyFrameToken(token, 'modal', 2)).toBe(false);
  expect(set).not.toHaveBeenCalled();
  expect(await tokens.verifyFrameToken(token, 'modal', 2)).toBe(true);
});

it('the runtime routes accept issuance from the top frame and redemption only by a child extension page in that tab', async () => {
  vi.stubGlobal('chrome', { storage: { session: { get: async () => ({}), set: async () => {} } } });
  const { createRuntimeRoutes } = await import('./runtime-routes');
  const { createRuntimeRouter } = await import('./runtime-router');
  const routes = createRuntimeRoutes({} as Parameters<typeof createRuntimeRoutes>[0]);
  const origin = 'chrome-extension://arcline/';
  const router = createRuntimeRouter(routes, () => origin);
  const send = (
    message: object,
    frameId: number | undefined,
    url = `${origin}sidepanel.html`,
    id = 5,
  ) =>
    new Promise<{ ok: boolean; token?: string }>((resolve) => {
      router(message, { frameId, url, tab: { id } as chrome.tabs.Tab }, (value) =>
        resolve(value as { ok: boolean; token?: string }),
      );
    });
  const issue = { arclineIssueFrameToken: 'overlay' };
  const page = 'https://example.test/';
  for (const id of [undefined, 4]) expect((await send(issue, id, page)).ok).toBe(false);
  const { token } = await send(issue, 0, page);
  expect(token).toMatch(/^[0-9a-f]{32}$/);
  const redeem = { arclineVerifyFrameToken: { token, kind: 'overlay' } };
  for (const id of [undefined, 0]) expect((await send(redeem, id)).ok).toBe(false);
  expect((await send(redeem, 1, page)).ok).toBe(false);
  expect((await send(redeem, 1, undefined, 6)).ok).toBe(false);
  expect((await send(redeem, 1)).ok).toBe(true);
  expect((await send(redeem, 1)).ok).toBe(false);
});
