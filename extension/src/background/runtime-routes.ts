import { debugFallback, debugWarn } from '../core/debug-log';
import { isOverlayCapableUrl, type OverlayContinuityTracker } from '../core/overlay-continuity';
import {
  isSwitcherInput,
  orderTabsByMru,
  type SwitcherInput,
  stepSwitcherIndex,
  type TabSwitcherItem,
  type TabSwitcherResponse,
} from '../core/tab-switcher';
import type { Command, SpaceMeta } from '../core/types';
import {
  swLoadWallpaper,
  swRemoveWallpaper,
  swResolveWallpaper,
  swSaveWallpaper,
  type WallpaperRpcMessage,
} from '../core/wallpapers';
import type { Engine } from './engine';
import type { FrameKind } from './frame-tokens';
import { issueFrameToken, verifyFrameToken } from './frame-tokens';
import { createRuntimeRouter, is, type RouteTable } from './runtime-router';
import { storage } from './storage';
import type { createTabSwitcherHost } from './tab-switcher-host';

type TriggerCommand = 'open-command-bar' | 'next-space' | 'previous-space' | 'toggle-pin';
type SidePanelMode = 'closed' | 'docked' | 'auto-fallback';

export interface RuntimeRouteDeps {
  engine: Engine;
  overlayContinuity: OverlayContinuityTracker;
  tabStateHydrated: Promise<void>;
  mruForWindow(windowId: number): readonly number[];
  nativeSidePanelOpen(): boolean;
  setNativeSidePanelMode(mode: SidePanelMode): void;
  closeNativeSidePanel(): Promise<void>;
  notifyOverlayOpen(tabId: number): void;
  runOpenCommandBar(tab?: chrome.tabs.Tab): Promise<void>;
  runSpaceOrPinCommand(
    command: 'next-space' | 'previous-space' | 'toggle-pin',
    tab?: chrome.tabs.Tab,
  ): Promise<void>;
  armAutoFallback(mode: 'docked' | 'auto-fallback'): void;
  tabSwitcher: Pick<ReturnType<typeof createTabSwitcherHost>, 'onCommand' | 'onPageInput'>;
}

const isFrameKind = is.literal<FrameKind>('overlay', 'modal');

export async function buildTabSwitcherList(
  deps: Pick<RuntimeRouteDeps, 'tabStateHydrated' | 'mruForWindow'>,
  windowId: number,
  direction: 1 | -1,
  limit: number,
): Promise<TabSwitcherResponse> {
  await deps.tabStateHydrated;
  const [tabs, activeSpaces, spaceMeta] = await Promise.all([
    chrome.tabs
      .query({ windowId })
      .catch(debugFallback('routes: tabs.query', [] as chrome.tabs.Tab[])),
    storage
      .getActiveSpaces()
      .catch(debugFallback('routes: active spaces', {} as Record<number, string>)),
    storage
      .getSpaceMeta()
      .catch(debugFallback('routes: space meta', {} as Record<string, SpaceMeta>)),
  ]);
  const ordered = orderTabsByMru<chrome.tabs.Tab>(tabs, deps.mruForWindow(windowId), limit);
  const activeSpaceId = activeSpaces[windowId];
  let accentHex: string | undefined;
  if (activeSpaceId) {
    const [spaceNode] = await chrome.bookmarks
      .get(activeSpaceId)
      .catch(debugFallback('routes: bookmarks.get', [] as chrome.bookmarks.BookmarkTreeNode[]));
    const byId = spaceMeta[`id:${activeSpaceId}`];
    const byName = spaceNode?.title ? spaceMeta[spaceNode.title] : undefined;
    accentHex = (byId?.theme ?? byName?.theme)?.nodes?.[0]?.hex;
  }
  const items: TabSwitcherItem[] = [];
  for (const t of ordered) {
    if (t.id === undefined) continue;
    const url = t.url ?? t.pendingUrl ?? '';
    items.push({
      id: t.id,
      title: t.title || url || 'Tab',
      url,
    });
  }
  const selectedIndex = items.length > 1 ? stepSwitcherIndex(0, direction, items.length) : 0;
  return { items, selectedIndex, accentHex };
}

async function runWallpaperRpc(rpc: WallpaperRpcMessage): Promise<unknown> {
  if (rpc.op === 'save') {
    await swSaveWallpaper(rpc.key, rpc.dataUrl, rpc.name, rpc.mime);
    return { ok: true };
  }
  if (rpc.op === 'remove') {
    await swRemoveWallpaper(rpc.key);
    return { ok: true };
  }
  if (rpc.op === 'load') return { ok: true, result: await swLoadWallpaper(rpc.key) };
  if (rpc.op === 'resolve') return { ok: true, result: await swResolveWallpaper(rpc.spaceId) };
  return { ok: false, error: 'Unknown wallpaper operation' };
}

async function closeNativeSidePanelAndMaybeReopen(
  deps: RuntimeRouteDeps,
  opts: { reopenFloatingOverlay?: boolean; windowId?: number },
): Promise<void> {
  await deps.closeNativeSidePanel();
  if (!opts.reopenFloatingOverlay) return;
  const winId =
    opts.windowId ??
    (
      await chrome.windows
        .getLastFocused({ windowTypes: ['normal'] })
        .catch(debugWarn('routes: windows.getLastFocused'))
    )?.id;
  if (winId === undefined) return;
  const [activeTab] = await chrome.tabs
    .query({ active: true, windowId: winId })
    .catch(debugFallback('routes: tabs.query', [] as chrome.tabs.Tab[]));
  const url = activeTab?.url ?? activeTab?.pendingUrl;
  if (activeTab?.id !== undefined && isOverlayCapableUrl(url)) {
    deps.overlayContinuity.setWindowOpen(winId, true);
    setTimeout(() => {
      if (activeTab.id !== undefined) deps.notifyOverlayOpen(activeTab.id);
    }, 40);
  }
}

async function initOrZoomResponse(
  deps: RuntimeRouteDeps,
  sender: chrome.runtime.MessageSender,
  isInit: boolean,
): Promise<{ zoom: number; autoOpen: boolean; nativeSidePanelOpen: boolean }> {
  const tabId = sender.tab?.id;
  const windowId = sender.tab?.windowId;
  const nativeSidePanelOpen = deps.nativeSidePanelOpen();
  const autoOpen =
    isInit && windowId !== undefined && !nativeSidePanelOpen
      ? deps.overlayContinuity.shouldAutoOpenOnInit(
          windowId,
          Boolean(sender.tab?.active),
          sender.tab?.url,
        )
      : false;
  if (tabId === undefined) return { zoom: 1, autoOpen, nativeSidePanelOpen };
  const zoom = await chrome.tabs.getZoom(tabId).catch(debugFallback('routes: tabs.getZoom', 1));
  return { zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1, autoOpen, nativeSidePanelOpen };
}

export function createRuntimeRoutes(
  deps: RuntimeRouteDeps,
): RouteTable<chrome.runtime.MessageSender> {
  return {
    arclineSwitcherInput: {
      policy: 'tab',
      validate: (v): v is { session: string; input: SwitcherInput } =>
        is.object(v) && is.string(v.session) && isSwitcherInput(v.input),
      handle: (p: { session: string; input: SwitcherInput }, sender) =>
        deps.tabSwitcher.onPageInput(p, sender),
    },
    // Ctrl+Tab caught inside the page (the experimental setting), handled like the hotkey.
    arclineSwitcherCommand: {
      policy: 'tab',
      validate: (v): v is 1 | -1 => v === 1 || v === -1,
      handle: (direction: 1 | -1, sender) => {
        deps.tabSwitcher.onCommand(direction, sender.tab);
        return { ok: true };
      },
    },
    arclineIssueFrameToken: {
      policy: 'tab',
      validate: isFrameKind,
      handle: async (kind: FrameKind, sender) => {
        const tabId = sender.tab?.id;
        if (tabId === undefined) return { ok: false };
        try {
          return { ok: true, token: await issueFrameToken(kind, tabId) };
        } catch (err) {
          debugWarn('routes: issue frame token')(err);
          return { ok: false };
        }
      },
    },
    arclineVerifyFrameToken: {
      policy: 'extensionPage',
      validate: (v): v is { token: string; kind: FrameKind } =>
        is.object(v) && is.string(v.token) && isFrameKind(v.kind),
      handle: async (p: { token: string; kind: FrameKind }, sender) => ({
        ok: await verifyFrameToken(p.token, p.kind, sender.tab?.id),
      }),
    },
    arclineWallpaper: {
      policy: 'extensionPage',
      validate: (v): v is WallpaperRpcMessage => is.object(v) && is.string(v.op),
      handle: (rpc: WallpaperRpcMessage) => runWallpaperRpc(rpc),
    },
    arclineTriggerCommand: {
      policy: 'any',
      validate: is.literal<TriggerCommand>(
        'open-command-bar',
        'next-space',
        'previous-space',
        'toggle-pin',
      ),
      handle: async (trigger: TriggerCommand, sender) => {
        try {
          if (trigger === 'open-command-bar') await deps.runOpenCommandBar(sender.tab);
          else await deps.runSpaceOrPinCommand(trigger, sender.tab);
          return { ok: true };
        } catch (err) {
          debugWarn('routes: trigger command')(err);
          return { ok: false };
        }
      },
    },
    arclineOpenFavoriteUrl: {
      policy: 'tab',
      validate: is.string,
      handle: async (url: string, sender) => {
        const windowId =
          sender.tab?.windowId ??
          (
            await chrome.windows
              .getLastFocused({ windowTypes: ['normal'] })
              .catch(debugWarn('routes: windows.getLastFocused'))
          )?.id;
        if (windowId !== undefined) {
          await deps.engine.run({ type: 'openFavoriteByUrl', windowId, url });
        }
        return { ok: true };
      },
    },
    arclineSetSidePanelMode: {
      policy: 'extensionPage',
      validate: is.literal('docked', 'auto-fallback'),
      handle: (mode: 'docked' | 'auto-fallback') => {
        deps.armAutoFallback(mode);
        deps.setNativeSidePanelMode(mode);
        return { ok: true };
      },
    },
    arclineCloseNativeSidePanel: {
      policy: 'extensionPage',
      validate: (v): v is true | { reopenFloatingOverlay?: boolean; windowId?: number } =>
        v === true || is.object(v),
      handle: async (p: true | { reopenFloatingOverlay?: boolean; windowId?: number }) => {
        await closeNativeSidePanelAndMaybeReopen(deps, p === true ? {} : p);
        return { ok: true };
      },
    },
    arclineOverlayState: {
      policy: 'tab',
      validate: is.literal('open', 'closed'),
      handle: (state: 'open' | 'closed', sender) => {
        const windowId = sender.tab?.windowId;
        if (windowId !== undefined) {
          deps.overlayContinuity.reportOverlayState(windowId, Boolean(sender.tab?.active), state);
        }
        return { ok: true };
      },
    },
    arclineInit: {
      policy: 'tab',
      validate: is.literal(true),
      handle: (_: true, sender) => initOrZoomResponse(deps, sender, true),
    },
    arclineGetZoom: {
      policy: 'tab',
      validate: is.literal(true),
      handle: (_: true, sender) => initOrZoomResponse(deps, sender, false),
    },
    arclineCommand: {
      policy: 'extensionPage',
      validate: (v): v is Command => is.object(v) && is.string(v.type),
      handle: async (cmd: Command) => {
        if (cmd.type === 'closeNativeSidePanel') {
          await deps.closeNativeSidePanel();
          return { ok: true };
        }
        try {
          return { ok: true, result: await deps.engine.run(cmd) };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
    },
  };
}

export function listenToRuntimeRoutes(deps: RuntimeRouteDeps): void {
  chrome.runtime.onMessage.addListener(
    createRuntimeRouter(createRuntimeRoutes(deps), () => chrome.runtime.getURL('')),
  );
}
