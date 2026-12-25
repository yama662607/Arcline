import { afterEach, describe, expect, test, vi } from 'vitest';
import { verifyFramedAccess } from '../frame-auth';

describe('verifyFramedAccess', () => {
  const originalTop = window.top;
  const originalParent = window.parent;
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;

  afterEach(() => {
    Object.defineProperty(window, 'top', { value: originalTop, configurable: true });
    Object.defineProperty(window, 'parent', { value: originalParent, configurable: true });
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  function setupFramed(sendMessage: (msg: unknown) => Promise<{ ok: boolean }>) {
    const parent = { postMessage: vi.fn() };
    Object.defineProperty(window, 'top', { value: parent, configurable: true });
    Object.defineProperty(window, 'parent', { value: parent, configurable: true });
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { sendMessage: vi.fn(sendMessage) },
    };
    return parent;
  }

  function dispatchToken(parent: unknown, token: string) {
    const event = new MessageEvent('message', {
      data: { arclineFrameToken: token },
      source: parent as MessageEventSource,
    });
    Object.defineProperty(event, 'isTrusted', { value: true });
    window.dispatchEvent(event);
  }

  test('ignores spoofed tokens and caps concurrent/queued verification IPC', async () => {
    const valid = 'a'.repeat(32);
    let active = 0;
    let maxActive = 0;
    let calls = 0;
    const resolvers: Array<() => void> = [];

    const parent = setupFramed(async (msg) => {
      const token = (msg as { arclineVerifyFrameToken: { token: string } }).arclineVerifyFrameToken
        .token;
      calls += 1;
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((r) => resolvers.push(r));
      active -= 1;
      return { ok: token === valid };
    });

    const promise = verifyFramedAccess('overlay');
    for (let i = 0; i < 200; i++) {
      dispatchToken(parent, i.toString(16).padStart(32, '0'));
    }
    // Concurrent calls must stay bounded to 2 instead of flooding the Service Worker.
    expect(maxActive).toBe(2);
    expect(active).toBe(2);

    // Drain the bounded burst (2 in-flight + 64 queued = 66 max).
    while (resolvers.length > 0) {
      resolvers.shift()?.();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(calls).toBe(66);

    dispatchToken(parent, valid);
    await new Promise((r) => setTimeout(r, 0));
    expect(resolvers.length).toBe(1);
    resolvers.shift()?.();
    expect(await promise).toBe(true);
  });
});
