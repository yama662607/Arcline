import { debugFallback, debugWarn } from '../core/debug-log';
import { isOverlayCapableUrl, type OverlayContinuityTracker } from '../core/overlay-continuity';
import { resolveSpaceMeta } from '../core/colors';
import {
  buildSwitcherRows,
  isSwitcherInput,
  type SwitcherInput,
  type SwitcherTabInput,
  stepSwitcherIndex,
  type TabSwitcherResponse,
} from '../core/tab-switcher';
import type { Command } from '../core/types';
import {
  swLoadWallpaper,
  swRemoveWallpaper,
  swResolveWallpaper,
  swSaveWallpaper,
  type WallpaperRpcMessage,
} from '../core/wallpapers';
import { activeSpaceOf, hueOf, loadContext, spaceOfTab } from './context';
import type { Engine } from './engine';
import type { FrameKind } from './frame-tokens';
import { issueFrameToken, verifyFrameToken } from './frame-tokens';
import { createRuntimeRouter, is, type RouteTable } from './runtime-router';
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
  const ctx = await loadContext(windowId).catch(debugFallback('routes: switcher context', null));
  if (!ctx) {
    // Without the Spaces (bookmark tree unreadable) the recent row still works.
    const plain = await chrome.tabs.query({ windowId });
    const tabs = plain.flatMap((t) =>
      t.id === undefined ? [] : [{ id: t.id, title: t.title || t.url || 'Tab', url: t.url ?? '' }],
    );
    const items = buildSwitcherRows({
      tabs,
      mruIds: deps.mruForWindow(windowId),
      spaces: [],
      limit,
    });
    const recent = items[0]?.items ?? [];
    return {
      rows: items,
      row: 0,
      col: recent.length > 1 ? stepSwitcherIndex(0, direction, recent.length) : 0,
      activeTabId: plain.find((t) => t.active)?.id,
    };
  }
  const currentSpaceId = activeSpaceOf(ctx) || undefined;
  const spaces = ctx.spaces.map((sp) => {
    const meta = resolveSpaceMeta(ctx.spaceMeta, sp.title, sp.id);
    return {
      id: sp.id,
      title: sp.title,
      color: meta?.theme?.nodes?.[0]?.hex ?? `hsl(${hueOf(ctx, sp.id)} 70% 62%)`,
    };
  });
  const tabs: SwitcherTabInput[] = [];
  for (const t of ctx.tabs) {
    if (t.id === undefined) continue;
    const url = t.url ?? t.pendingUrl ?? '';
    tabs.push({
      id: t.id,
      title: t.title || url || 'Tab',
      url,
      spaceId: spaceOfTab(ctx, t),
    });
  }
  const rows = buildSwitcherRows({
    tabs,
    mruIds: deps.mruForWindow(windowId),
    spaces,
    currentSpaceId,
    limit,
  });
  const recent = rows[0]?.items ?? [];
  const accentHex = spaces.find((sp) => sp.id === currentSpaceId)?.color;
  return {
    rows,
    row: 0,
    col: recent.length > 1 ? stepSwitcherIndex(0, direction, recent.length) : 0,
    activeTabId: ctx.tabs.find((t) => t.active)?.id,
    accentHex: accentHex?.startsWith('#') ? accentHex : undefined,
  };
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
