/**
 * Table-driven `chrome.runtime.onMessage` router.
 *
 * Every message is a single-key object (`{ arclineInit: true }`, `{ arclineCommand: {...} }`, ...).
 * Each key declares, in one place:
 * - `policy`: which senders may use it
 *   - `extensionPage`: only Arcline's own pages (Side Panel, overlay iframe, Command Bar, Onboarding)
 *   - `tab`: anything running inside a browser tab (content scripts, or extension pages in a tab)
 *   - `any`: no restriction beyond being this extension
 * - `validate`: a runtime guard for the payload (messages are untyped at the boundary)
 * - `handle`: returns the response object, synchronously or as a Promise
 */

export type SenderPolicy = 'extensionPage' | 'tab' | 'any';

export interface RouteSender {
  url?: string;
  tab?: { id?: number; windowId?: number; active?: boolean; url?: string };
}

export interface Route<P, S extends RouteSender = RouteSender> {
  policy: SenderPolicy;
  validate: (payload: unknown) => payload is P;
  handle: (payload: P, sender: S) => unknown;
}

// biome-ignore lint/suspicious/noExplicitAny: heterogeneous route table, each entry is checked by its own guard
export type RouteTable<S extends RouteSender = RouteSender> = Record<string, Route<any, S>>;

export function senderAllowed(
  policy: SenderPolicy,
  sender: RouteSender,
  extensionOrigin: string,
): boolean {
  if (policy === 'any') return true;
  if (policy === 'extensionPage') return Boolean(sender.url?.startsWith(extensionOrigin));
  return sender.tab?.id !== undefined;
}

/** Finds the first route whose key is present on the message, in table order. */
export function matchRoute<S extends RouteSender>(
  routes: RouteTable<S>,
  message: unknown,
): { key: string; payload: unknown } | undefined {
  if (!message || typeof message !== 'object') return undefined;
  const record = message as Record<string, unknown>;
  for (const key of Object.keys(routes)) {
    if (record[key] !== undefined) return { key, payload: record[key] };
  }
  return undefined;
}

/**
 * Builds an `onMessage` listener. Unknown messages return `false` without responding so other
 * listeners (e.g. extension pages) can still handle them.
 */
export function createRuntimeRouter<S extends RouteSender>(
  routes: RouteTable<S>,
  extensionOrigin: () => string,
): (message: unknown, sender: S, sendResponse: (response: unknown) => void) => boolean {
  return (message, sender, sendResponse) => {
    const matched = matchRoute(routes, message);
    if (!matched) return false;
    const route = routes[matched.key];
    if (!route) return false;
    if (!senderAllowed(route.policy, sender, extensionOrigin())) {
      sendResponse({ ok: false, error: `Unauthorized sender for ${matched.key}` });
      return false;
    }
    if (!route.validate(matched.payload)) {
      sendResponse({ ok: false, error: `Invalid payload for ${matched.key}` });
      return false;
    }
    let result: unknown;
    try {
      result = route.handle(matched.payload, sender);
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
    if (result instanceof Promise) {
      result.then(sendResponse, (err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
      return true;
    }
    sendResponse(result);
    return false;
  };
}

export const is = {
  literal:
    <T extends string | boolean>(...values: T[]) =>
    (v: unknown): v is T =>
      values.includes(v as T),
  number: (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v),
  string: (v: unknown): v is string => typeof v === 'string',
  object: (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v),
};
