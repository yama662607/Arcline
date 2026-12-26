import { afterEach, describe, expect, test, vi } from 'vitest';
import { verifyFramedAccess } from './frame-auth';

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

  function dispatchToken(parent: unknown, token: string, trusted = true) {
    const port = { start: vi.fn(), close: vi.fn() };
    const event = new MessageEvent('message', {
      data: { arclineFrameToken: token },
      source: parent as MessageEventSource,
    });
    Object.defineProperty(event, 'isTrusted', { value: trusted });
    Object.defineProperty(event, 'ports', { value: [port] });
    window.dispatchEvent(event);
    return port;
  }

  test('accepts the host arriving at the end of a saturated burst', async () => {
    const valid = 'f'.repeat(32);
    const check = vi.fn(async (msg: unknown) => ({
      ok:
        (msg as { arclineVerifyFrameToken: { token: string } }).arclineVerifyFrameToken.token ===
        valid,
    }));
    const parent = setupFramed(check);
    const allowed = verifyFramedAccess('modal');
    dispatchToken({}, valid);
    dispatchToken(parent, valid, false);
    expect(check).not.toHaveBeenCalled();
    for (let i = 0; i < 500; i++) dispatchToken(parent, i.toString(16).padStart(32, '0'));
    dispatchToken(parent, valid);
    await vi.waitFor(() =>
      expect(
        check.mock.calls.some(
          ([msg]) =>
            (msg as { arclineVerifyFrameToken: { token: string } }).arclineVerifyFrameToken
              .token === valid,
        ),
      ).toBe(true),
    );
    expect(await allowed).toBe(true);
    expect(check.mock.calls.length).toBeLessThanOrEqual(66);
  });

  test('requests a fresh reply after losing one in the middle of a burst', async () => {
    const valid = 'e'.repeat(32);
    const parent = setupFramed(async (msg) => ({
      ok:
        (msg as { arclineVerifyFrameToken: { token: string } }).arclineVerifyFrameToken.token ===
        valid,
    }));
    const allowed = verifyFramedAccess('overlay');
    for (let i = 0; i < 65; i++) dispatchToken(parent, i.toString(16).padStart(32, '0'));
    const displaced = dispatchToken(parent, valid);
    for (let i = 65; i < 300; i++) dispatchToken(parent, i.toString(16).padStart(32, '0'));
    await vi.waitFor(() => expect(parent.postMessage).toHaveBeenCalledTimes(2));
    expect(displaced.close).toHaveBeenCalledOnce();
    expect(displaced.start).not.toHaveBeenCalled();
    const selected = dispatchToken(parent, valid);
    expect(await allowed).toBe(true);
    expect(selected.start).toHaveBeenCalledOnce();
  });

  test('fails closed with a fixed IPC budget across successive bursts', async () => {
    const check = vi.fn(async () => ({ ok: false }));
    const parent = setupFramed(check);
    const allowed = verifyFramedAccess('overlay');
    for (let batch = 0; batch < 5; batch++) {
      for (let i = 0; i < 200; i++) {
        dispatchToken(parent, (batch * 200 + i).toString(16).padStart(32, '0'));
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(await allowed).toBe(false);
    expect(check).toHaveBeenCalledTimes(128);
    expect(parent.postMessage.mock.calls.length).toBeLessThanOrEqual(2);
  });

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
