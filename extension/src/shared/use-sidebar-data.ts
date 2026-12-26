import { useCallback, useEffect, useRef, useState } from 'react';
import { debugFallback, debugWarn } from './debug-log';
import { EMPTY_STATE, patchLiveTab } from '../core/derive';
import { DEFAULT_SETTINGS } from '../core/settings';
import type { ArchivedTab, Settings, SidebarState } from '../core/types';
import {
  getCurrentWindowId,
  loadArchivedTabs,
  loadSettings,
  loadSidebarState,
  sendCommand,
  subscribeToWindowUpdates,
} from './api';

export interface SidebarDataOptions {
  /** Ask the background to reconcile (with pin recovery) before the first load. */
  reconcileOnMount?: boolean;
  /** Called after a background-triggered reload of the sidebar state (tabs/groups changed). */
  onReload?: () => void;
  /** Called when archived tabs change, in addition to refreshing `archivedTabs`. */
  onArchiveChange?: () => void;
}

export interface SidebarData {
  windowId: number | null;
  state: SidebarState;
  setState: React.Dispatch<React.SetStateAction<SidebarState>>;
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  archivedTabs: ArchivedTab[];
  /** True once window, settings, archive and sidebar state are committed in one batch. */
  loaded: boolean;
  reload: () => Promise<void>;
}

/**
 * Loads and live-subscribes the current window's Arcline state (Spaces, tabs, settings, archive).
 * Shared by the Side Panel and the start page so both react to the same background updates.
 */
export function useSidebarData(options: SidebarDataOptions = {}): SidebarData {
  const [windowId, setWindowId] = useState<number | null>(null);
  const [state, setState] = useState<SidebarState>(EMPTY_STATE);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [archivedTabs, setArchivedTabs] = useState<ArchivedTab[]>([]);
  const [loaded, setLoaded] = useState(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const windowIdRef = useRef<number | null>(null);

  const reloadRevision = useRef(0);
  const reloadWindow = useCallback(async (winId: number) => {
    const revision = ++reloadRevision.current;
    try {
      const next = await loadSidebarState(winId);
      if (windowIdRef.current === winId && revision === reloadRevision.current) setState(next);
    } catch (error) {
      console.warn('[Arcline] loadSidebarState failed', error);
    }
  }, []);

  const reload = useCallback(async () => {
    if (windowIdRef.current !== null) await reloadWindow(windowIdRef.current);
  }, [reloadWindow]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active = true;
    let lookup = 0;
    let binding = 0;
    // Chrome preserves the document, including the extension iframe, across a tab move.
    const bindWindow = async () => {
      const request = ++lookup;
      const winId = await getCurrentWindowId();
      if (!active || request !== lookup || winId === windowIdRef.current) return;
      const current = ++binding;
      cleanup?.();
      cleanup = undefined;
      if (windowIdRef.current !== null) {
        // Do not accept commands for the previous window while reconciling the new one.
        setWindowId(null);
        setState(EMPTY_STATE);
        setLoaded(false);
      }
      windowIdRef.current = winId;
      reloadRevision.current++;
      const [loadedSettings, loadedArchive] = await Promise.all([
        loadSettings(),
        loadArchivedTabs().catch(debugFallback('sidebar-data: archive', [] as ArchivedTab[])),
      ]);
      if (!active || current !== binding) return;
      if (optionsRef.current.reconcileOnMount) {
        await sendCommand({ type: 'reconcile', windowId: winId, recover: true }).catch(
          debugWarn('sidebar-data: reconcile'),
        );
      }
      const initialState = await loadSidebarState(winId).catch((error: unknown) => {
        console.warn('[Arcline] loadSidebarState failed', error);
        return EMPTY_STATE as SidebarState;
      });
      if (!active || current !== binding) return;
      // Commit everything in one React batch so the first paint is complete.
      setWindowId(winId);
      setSettings(loadedSettings);
      setArchivedTabs(loadedArchive);
      setState(initialState);
      setLoaded(true);

      cleanup = subscribeToWindowUpdates(winId, {
        onReload: () => {
          void reloadWindow(winId);
          optionsRef.current.onReload?.();
        },
        onTabPatch: (tabId, patch) => setState((prev) => patchLiveTab(prev, tabId, patch)),
        onSettingsChange: () => {
          void loadSettings()
            .then((next) => {
              if (active && current === binding) setSettings(next);
            })
            .catch(debugWarn('sidebar-data: settings'));
        },
        onArchiveChange: () => {
          void loadArchivedTabs()
            .then((next) => {
              if (active && current === binding) setArchivedTabs(next);
            })
            .catch(debugWarn('sidebar-data: archive refresh'));
          optionsRef.current.onArchiveChange?.();
        },
      });
    };
    const identify = () => void bindWindow().catch(debugWarn('sidebar-data: window'));
    chrome.tabs.onAttached.addListener(identify);
    identify();

    return () => {
      active = false;
      chrome.tabs.onAttached.removeListener(identify);
      windowIdRef.current = null;
      reloadRevision.current++;
      cleanup?.();
    };
  }, [reloadWindow]);

  return { windowId, state, setState, settings, setSettings, archivedTabs, loaded, reload };
}
