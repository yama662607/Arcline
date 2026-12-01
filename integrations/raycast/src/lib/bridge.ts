import { randomUUID } from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface LiveBrowserTab {
  id: number;
  windowId: number;
  title: string;
  url: string;
  active: boolean;
  favIconUrl: string | null;
  audible: boolean;
  muted: boolean;
}

export interface BridgePinResult {
  id: string;
  title: string;
  url: string;
  space: string;
  folder?: string | null;
}

function bridgeSocketPath(): string {
  return process.env.ARCLINE_BRIDGE_SOCKET || path.join(os.homedir(), '.arcline', 'bridge.sock');
}

interface BridgeEnvelope<T> {
  ok?: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

/**
 * Sends a single JSON-RPC line to Arcline's local Unix socket bridge (`~/.arcline/bridge.sock`).
 * Resolves to `null` when the bridge is not installed or the browser is closed so callers can
 * fall back cleanly to local Bookmarks/History files.
 */
export function callArclineBridge<T>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = 1800,
): Promise<T | null> {
  return new Promise((resolve) => {
    const sock = bridgeSocketPath();
    const id = randomUUID();
    const client = net.createConnection(sock);
    let buf = '';
    let settled = false;

    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.destroy();
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    client.setEncoding('utf8');
    client.on('connect', () => {
      client.write(`${JSON.stringify({ id, method, params })}\n`);
    });
    client.on('data', (chunk: string) => {
      buf += chunk;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      try {
        const resp = JSON.parse(buf.slice(0, nl).trim()) as BridgeEnvelope<T>;
        finish(resp.ok ? ((resp.data ?? ({} as T)) as T) : null);
      } catch {
        finish(null);
      }
    });
    client.on('error', () => finish(null));
    client.on('end', () => finish(null));
  });
}

export async function listLiveTabs(): Promise<LiveBrowserTab[] | null> {
  const res = await callArclineBridge<{ tabs: LiveBrowserTab[] }>('tabs.list');
  return res?.tabs ?? null;
}

export async function focusLiveTab(tabId: number): Promise<boolean> {
  const res = await callArclineBridge<{ focused: boolean }>('tabs.focus', { tabId });
  return res?.focused === true;
}

export async function switchArclineSpace(space: string): Promise<boolean> {
  const res = await callArclineBridge<{ switched: boolean }>('space.switch', { space });
  return res?.switched === true;
}

export async function pinActiveBrowserTab(space?: string): Promise<BridgePinResult | null> {
  return callArclineBridge<BridgePinResult>('tabs.pinActive', space ? { space } : {});
}

export async function addPinLive(opts: {
  space: string;
  url: string;
  title?: string;
  folder?: string;
}): Promise<BridgePinResult | null> {
  return callArclineBridge<BridgePinResult>('pin.add', {
    space: opts.space,
    url: opts.url,
    ...(opts.title ? { title: opts.title } : {}),
    ...(opts.folder ? { folder: opts.folder } : {}),
  });
}

export async function deletePinLive(id: string): Promise<boolean> {
  const res = await callArclineBridge<{ deleted?: boolean }>('pin.delete', { id });
  return res !== null;
}

export async function addFavoriteLive(url: string, title?: string): Promise<boolean> {
  const res = await callArclineBridge<{ id?: string }>('favorite.add', {
    url,
    ...(title ? { title } : {}),
  });
  return res !== null;
}

export async function deleteFavoriteLive(id: string): Promise<boolean> {
  const res = await callArclineBridge<{ deleted?: boolean }>('favorite.delete', { id });
  return res !== null;
}
