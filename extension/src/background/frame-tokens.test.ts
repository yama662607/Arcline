import { afterEach, expect, it, vi } from 'vitest';
import { issueFrameToken, verifyFrameToken } from './frame-tokens';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('requires the issuing tab and kind, and consumes a token exactly once', async () => {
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
