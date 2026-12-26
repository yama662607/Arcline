import type { Engine } from './engine';
import * as spaces from './bridge-spaces';
import * as bookmarks from './bridge-bookmarks';
import * as sites from './bridge-sites';
import * as tabs from './bridge-tabs';

const NATIVE_HOST_NAME = 'com.arcline.bridge';

interface BridgeRequest {
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

interface BridgeResponse {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

async function handleBridgeMethod(
  engine: Engine,
  method: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  switch (method) {
    case 'ping':
      return spaces.ping();
    case 'spaces.list':
      return spaces.listSpaces();
    case 'space.create':
      return spaces.createSpace(engine, params);
    case 'space.rename':
      return spaces.renameSpace(engine, params);
    case 'space.tree':
      return spaces.spaceTree(params);
    case 'space.theme':
      return spaces.themeSpace(engine, params);
    case 'space.delete':
      return spaces.deleteSpace(engine, params);
    case 'space.switch':
      return spaces.switchSpace(engine, params);
    case 'pin.add':
      return bookmarks.addPin(params);
    case 'pin.rename':
      return bookmarks.renamePin(engine, params);
    case 'pin.move':
      return bookmarks.movePin(engine, params);
    case 'pin.delete':
    case 'folder.delete':
    case 'bookmarks.delete':
      return bookmarks.deleteBookmark(engine, params, method === 'folder.delete');
    case 'folder.create':
      return bookmarks.createFolder(params);
    case 'folder.rename':
      return bookmarks.renameFolder(params);
    case 'bookmarks.tree':
      return bookmarks.bookmarkTree(params);
    case 'bookmarks.move':
      return bookmarks.moveBookmarks(params);
    case 'favorite.add':
      return bookmarks.addFavorite(engine, params);
    case 'favorite.delete':
      return bookmarks.deleteFavorite(engine, params);
    case 'siteSearch.list':
      return sites.listSiteSearches();
    case 'siteSearch.add':
      return sites.addSiteSearch(params);
    case 'siteSearch.edit':
      return sites.editSiteSearch(params);
    case 'siteSearch.delete':
      return sites.deleteSiteSearch(params);
    case 'siteSearch.setEnabled':
      return sites.setSiteSearchEnabled(params);
    case 'tabs.list':
      return tabs.listTabs();
    case 'tabs.focus':
      return tabs.focusTab(params);
    case 'tabs.pinActive':
      return tabs.pinActiveTab(params);
    default:
      throw new Error(`Unknown bridge method: ${method}`);
  }
}

export function startNativeBridge(engine: Engine): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.connectNative) return;
  let port: chrome.runtime.Port | null = null;
  let retryDelayMs = 3000;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const connect = () => {
    if (port) return;
    try {
      const nextPort = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      port = nextPort;
      nextPort.onMessage.addListener((raw: unknown) => {
        retryDelayMs = 3000;
        const req = raw as BridgeRequest | undefined;
        if (!req || typeof req.id !== 'string' || typeof req.method !== 'string') return;
        void handleBridgeMethod(engine, req.method, req.params ?? {})
          .then((data) => {
            const resp: BridgeResponse = { id: req.id, ok: true, data };
            try {
              nextPort.postMessage(resp);
            } catch {
              // Port closed mid-request
            }
          })
          .catch((err) => {
            const resp: BridgeResponse = {
              id: req.id,
              ok: false,
              error: {
                code: 'BRIDGE_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
            };
            try {
              nextPort.postMessage(resp);
            } catch {
              // Port closed mid-request
            }
          });
      });

      nextPort.onDisconnect.addListener(() => {
        // Consume lastError silently so Chrome never logs an uncaught error when the optional bridge isn't installed
        const errMsg = chrome.runtime.lastError?.message ?? '';
        port = null;
        if (/not found/i.test(errMsg)) {
          // Optional native host not installed on this machine — don't spam reconnects
          return;
        }
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          connect();
        }, retryDelayMs);
        retryDelayMs = Math.min(30_000, retryDelayMs * 2);
      });
    } catch {
      port = null;
    }
  };

  connect();
}
