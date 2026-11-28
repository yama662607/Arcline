import { describe, expect, it, vi } from 'vitest';
import { createRuntimeRouter, is, type RouteTable, senderAllowed } from './runtime-router';

const ORIGIN = 'chrome-extension://arcline/';
const extensionPage = { url: `${ORIGIN}sidepanel.html` };
const contentScript = { url: 'https://example.com/', tab: { id: 7, windowId: 1 } };
const extensionPageInTab = { url: `${ORIGIN}empty-space.html`, tab: { id: 8, windowId: 1 } };

describe('senderAllowed', () => {
  it('restricts extensionPage routes to Arcline pages', () => {
    expect(senderAllowed('extensionPage', extensionPage, ORIGIN)).toBe(true);
    expect(senderAllowed('extensionPage', contentScript, ORIGIN)).toBe(false);
    expect(senderAllowed('extensionPage', { url: 'https://evil.example/' }, ORIGIN)).toBe(false);
  });

  it('requires a tab for tab routes (content scripts or extension pages in a tab)', () => {
    expect(senderAllowed('tab', contentScript, ORIGIN)).toBe(true);
    expect(senderAllowed('tab', extensionPageInTab, ORIGIN)).toBe(true);
    expect(senderAllowed('tab', extensionPage, ORIGIN)).toBe(false);
  });
});

describe('createRuntimeRouter', () => {
  const makeRouter = (routes: RouteTable) => createRuntimeRouter(routes, () => ORIGIN);

  it('ignores unknown messages without responding so other listeners can handle them', () => {
    const router = makeRouter({ known: { policy: 'any', validate: is.string, handle: () => 1 } });
    const send = vi.fn();
    expect(router({ other: true }, extensionPage, send)).toBe(false);
    expect(router('not-an-object', extensionPage, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects senders outside the route policy before running the handler', () => {
    const handle = vi.fn();
    const router = makeRouter({
      arclineCommand: { policy: 'extensionPage', validate: is.object, handle },
    });
    const send = vi.fn();
    router({ arclineCommand: { type: 'deleteSpace' } }, contentScript, send);
    expect(handle).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({
      ok: false,
      error: 'Unauthorized sender for arclineCommand',
    });
  });

  it('rejects payloads that fail validation', () => {
    const handle = vi.fn();
    const router = makeRouter({
      arclineSwitchTabId: { policy: 'tab', validate: is.number, handle },
    });
    const send = vi.fn();
    router({ arclineSwitchTabId: 'abc' }, contentScript, send);
    expect(handle).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({
      ok: false,
      error: 'Invalid payload for arclineSwitchTabId',
    });
  });

  it('responds synchronously for plain results and keeps the channel open for promises', async () => {
    const router = makeRouter({
      sync: { policy: 'any', validate: is.literal(true), handle: () => ({ ok: true }) },
      async: {
        policy: 'any',
        validate: is.literal(true),
        handle: async (_p, sender) => ({ ok: true, tab: sender.tab?.id }),
      },
      fails: {
        policy: 'any',
        validate: is.literal(true),
        handle: async () => {
          throw new Error('boom');
        },
      },
    });
    const syncSend = vi.fn();
    expect(router({ sync: true }, extensionPage, syncSend)).toBe(false);
    expect(syncSend).toHaveBeenCalledWith({ ok: true });

    const asyncSend = vi.fn();
    expect(router({ async: true }, contentScript, asyncSend)).toBe(true);
    await vi.waitFor(() => expect(asyncSend).toHaveBeenCalledWith({ ok: true, tab: 7 }));

    const failSend = vi.fn();
    expect(router({ fails: true }, extensionPage, failSend)).toBe(true);
    await vi.waitFor(() => expect(failSend).toHaveBeenCalledWith({ ok: false, error: 'boom' }));
  });

  it('dispatches by table order when several keys are present', () => {
    const first = vi.fn(() => 'first');
    const second = vi.fn(() => 'second');
    const router = makeRouter({
      a: { policy: 'any', validate: is.literal(true), handle: first },
      b: { policy: 'any', validate: is.literal(true), handle: second },
    });
    const send = vi.fn();
    router({ b: true, a: true }, extensionPage, send);
    expect(send).toHaveBeenCalledWith('first');
    expect(second).not.toHaveBeenCalled();
  });
});
