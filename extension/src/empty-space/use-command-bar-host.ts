import { postToHost } from '../shared/frame-auth';
import { FRAME_MESSAGE } from '../core/frame-messages';
import { useCallback, useEffect, useMemo } from 'react';
import type { CommandBarItem, CommandBarTab } from '../core/command-bar';
import { debugFallback, debugWarn } from '../shared/debug-log';
import { isSafeNavigableUrl } from '../core/snapshot';
import type { ArchivedTab, Settings, SidebarState, Space } from '../core/types';
import {
  resolveColorScheme,
  spaceHueOf,
  useRootSpaceHue,
  useSystemDark,
} from '../shared/appearance';
import { useSidebarData } from '../shared/use-sidebar-data';
import { saveSettings, sendCommand } from '../shared/api';
import { requestedSpaceIdOf, type StartPageMode } from './mode';
import { useOpenTabs } from './use-open-tabs';

export interface CommandBarHostData {
  windowId: number | null;
  state: SidebarState;
  settings: Settings;
  space: Space | undefined;
  openTabs: CommandBarTab[];
  archived: ArchivedTab[];
  resolvedScheme: 'light' | 'dark';
  /** Window, Spaces, settings and open tabs are loaded (history is loaded by the card itself). */
  loaded: boolean;
}

export interface CommandBarHost extends CommandBarHostData {
  /** Esc / outside click: leave without acting. */
  cancel: () => void;
  /** Runs a non-URL Command Bar item, then dismisses the bar. */
  execute: (item: CommandBarItem) => Promise<void>;
  /** Opens a typed URL / search in the way the current mode requires. */
  navigate: (url: string) => Promise<void>;
}

const NATIVE_PAGE_RE = /^(?:chrome|brave):\/\//i;

/**
 * New Tab Command Bar cancel: re-activate the exact origin tab (or the most recent normal webpage)
 * and close this tab, unless it is the window's only tab.
 */
async function returnToOriginTab(returnTabId: number | undefined): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.getCurrent || !chrome.tabs?.query)
    return false;
  const [cur, all] = await Promise.all([
    chrome.tabs.getCurrent(),
    chrome.tabs.query({ currentWindow: true }),
  ]);
  if (cur?.id === undefined || all.length <= 1) return false;
  const target =
    (returnTabId !== undefined && returnTabId !== cur.id
      ? all.find((tab) => tab.id === returnTabId)
      : undefined) ??
    all
      .filter(
        (tab) =>
          tab.id !== undefined &&
          tab.id !== cur.id &&
          !(tab.url ?? '').includes('empty-space.html?commandBar=1') &&
          !NATIVE_PAGE_RE.test(tab.url ?? ''),
      )
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
  if (target?.id !== undefined) {
    await chrome.tabs
      .update(target.id, { active: true })
      .catch(debugWarn('command-bar: tabs.update'));
  }
  await chrome.tabs.remove(cur.id);
  return true;
}

/** True when the item's action already moved the user to another tab in this window. */
async function selfStillActive(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.getCurrent) return true;
  const cur = await chrome.tabs.getCurrent().catch(debugWarn('command-bar: tabs.getCurrent'));
  if (cur?.id === undefined) return true;
  const fresh = await chrome.tabs.get(cur.id).catch(debugWarn('command-bar: tabs.get'));
  return fresh?.active ?? true;
}

/** A popup may outlive its last ordinary window. Never send a query to the other browsing mode. */
export async function openPopupResult(url: string): Promise<void> {
  const wins = await chrome.windows
    .getAll({ windowTypes: ['normal'] })
    .catch(debugFallback('command-bar: windows.getAll', [] as chrome.windows.Window[]));
  const { incognito } = await chrome.windows.getCurrent();
  if (typeof incognito !== 'boolean') throw new Error('Cannot determine browsing mode');
  const targetWin = wins.find((win) => win.incognito === incognito);
  if (targetWin?.id !== undefined) {
    await chrome.tabs.create({ windowId: targetWin.id, url, active: true });
    await chrome.windows
      .update(targetWin.id, { focused: true })
      .catch(debugWarn('command-bar: windows.update'));
  } else {
    await chrome.windows.create({ url, type: 'normal', incognito, focused: true });
  }
}

/**
 * Shared data + behavior for every place the Command Bar is hosted (start page modes and the
 * iframe modal). `hideBar` is used by the empty canvas, which keeps the page and only hides the bar.
 */
export function useCommandBarHost(mode: StartPageMode, hideBar: () => void): CommandBarHost {
  const { windowId, state, settings, setSettings, archivedTabs, loaded } = useSidebarData();
  const { tabs: openTabs, loaded: tabsLoaded } = useOpenTabs();
  const systemDark = useSystemDark();

  const requestedSpaceId = requestedSpaceIdOf(mode);
  const space = useMemo(() => {
    if (requestedSpaceId) {
      const match = state.spaces.find((s) => s.id === requestedSpaceId);
      if (match) return match;
    }
    return state.spaces.find((s) => s.id === state.activeSpaceId) ?? state.spaces[0];
  }, [state.spaces, state.activeSpaceId, requestedSpaceId]);

  const resolvedScheme = resolveColorScheme(space?.theme?.appearance, settings.theme, systemDark);
  useRootSpaceHue(spaceHueOf(space?.theme, space?.hue));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedScheme);
    if (mode.kind !== 'modal' && space?.name) {
      document.title = `${space.name} — Arcline`;
    }
  }, [mode.kind, space?.name, resolvedScheme]);

  const cancel = useCallback(() => {
    switch (mode.kind) {
      case 'modal':
        postToHost({ type: FRAME_MESSAGE.commandBarClose });
        return;
      case 'popup':
        window.close();
        return;
      case 'canvas':
        hideBar();
        return;
      case 'newtab':
        void returnToOriginTab(mode.returnTabId)
          .then((closed) => {
            if (!closed) hideBar();
          })
          .catch((err: unknown) => {
            debugWarn('command-bar: return to origin')(err);
            hideBar();
          });
        return;
    }
  }, [mode, hideBar]);

  /** After an item ran: leave the user where the action took them. */
  const finish = useCallback(async () => {
    if (mode.kind === 'newtab' && !(await selfStillActive())) {
      // The action activated another tab; closing this one must not jump back to the origin tab.
      const cur = await chrome.tabs.getCurrent().catch(debugWarn('command-bar: tabs.getCurrent'));
      if (cur?.id !== undefined) {
        await chrome.tabs.remove(cur.id).catch(debugWarn('command-bar: tabs.remove'));
      }
      return;
    }
    cancel();
  }, [mode.kind, cancel]);

  const navigate = useCallback(
    async (url: string) => {
      if (!isSafeNavigableUrl(url)) return;
      if (mode.kind === 'modal') {
        if (windowId !== null && space) {
          await sendCommand({ type: 'openTab', windowId, spaceId: space.id, url });
        } else {
          await chrome.tabs.create({
            ...(windowId !== null ? { windowId } : {}),
            url,
            active: true,
          });
        }
        cancel();
        return;
      }
      if (mode.kind === 'popup') {
        await openPopupResult(url);
        window.close();
        return;
      }
      window.location.href = url;
    },
    [mode.kind, windowId, space, cancel],
  );

  const execute = useCallback(
    async (item: CommandBarItem) => {
      const { action } = item;
      switch (action.type) {
        case 'openUrl':
          await navigate(action.url);
          return;
        case 'switchTab':
          await chrome.tabs
            .update(action.tabId, { active: true })
            .catch(debugWarn('command-bar: tabs.update'));
          if (action.windowId !== undefined) {
            await chrome.windows
              .update(action.windowId, { focused: true })
              .catch(debugWarn('command-bar: windows.update'));
          }
          break;
        case 'openFavorite':
          if (windowId !== null) {
            await sendCommand({ type: 'openFavorite', windowId, favoriteId: action.favoriteId });
          } else if (item.url) {
            await navigate(item.url);
            return;
          }
          break;
        case 'openPin':
          if (windowId !== null) {
            await sendCommand({ type: 'openPin', windowId, pinId: action.pinId });
          } else if (item.url) {
            await navigate(item.url);
            return;
          }
          break;
        case 'restoreArchived':
          if (windowId !== null) {
            await sendCommand({
              type: 'restoreArchived',
              windowId,
              spaceId: action.spaceId || space?.id || '',
              archiveId: action.archiveId,
            });
          }
          break;
        case 'quickAction':
          if (action.id === 'newSpace' && windowId !== null) {
            await sendCommand({ type: 'createSpace', windowId, name: 'Space' });
          } else if (action.id === 'toggleTheme') {
            const next: Settings = {
              ...settings,
              theme: resolvedScheme === 'dark' ? 'light' : 'dark',
            };
            setSettings(next);
            await saveSettings(next);
          } else if (action.id === 'clearTodayTabs' && windowId !== null && space) {
            await sendCommand({ type: 'clearSpaceTabs', windowId, spaceId: space.id });
          } else if (action.id === 'openSettings' && windowId !== null) {
            await chrome.sidePanel
              ?.open?.({ windowId })
              .catch(debugWarn('command-bar: sidePanel.open'));
          } else if (action.id === 'openOnboarding') {
            await chrome.tabs.create({
              url: chrome.runtime.getURL('onboarding.html'),
              active: true,
            });
          } else if (action.id === 'openShortcuts') {
            await chrome.tabs.create({ url: 'chrome://extensions/shortcuts', active: true });
          } else {
            return;
          }
          break;
      }
      await finish();
    },
    [navigate, finish, windowId, space, settings, setSettings, resolvedScheme],
  );

  return {
    windowId,
    state,
    settings,
    space,
    openTabs,
    archived: archivedTabs,
    resolvedScheme,
    loaded: loaded && tabsLoaded,
    cancel,
    execute,
    navigate,
  };
}
