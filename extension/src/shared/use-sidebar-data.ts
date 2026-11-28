import { useCallback, useEffect, useRef, useState } from 'react';
import { debugFallback, debugWarn } from '../core/debug-log';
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
} from '../sidepanel/api';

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

  const reloadWindow = useCallback(async (winId: number) => {
    try {
      setState(await loadSidebarState(winId));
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

    (async () => {
      const [winId, loadedSettings, loadedArchive] = await Promise.all([
        getCurrentWindowId(),
        loadSettings(),
        loadArchivedTabs().catch(debugFallback('sidebar-data: archive', [] as ArchivedTab[])),
      ]);
      if (!active) return;
      if (optionsRef.current.reconcileOnMount) {
        await sendCommand({ type: 'reconcile', windowId: winId, recover: true }).catch(
          debugWarn('sidebar-data: reconcile'),
        );
      }
      const initialState = await loadSidebarState(winId).catch((error: unknown) => {
        console.warn('[Arcline] loadSidebarState failed', error);
        return EMPTY_STATE as SidebarState;
      });
      if (!active) return;
      // Commit everything in one React batch so the first paint is complete.
      windowIdRef.current = winId;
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
              if (active) setSettings(next);
            })
            .catch(debugWarn('sidebar-data: settings'));
        },
        onArchiveChange: () => {
          void loadArchivedTabs()
            .then((next) => {
              if (active) setArchivedTabs(next);
            })
            .catch(debugWarn('sidebar-data: archive refresh'));
          optionsRef.current.onArchiveChange?.();
        },
      });
    })();

    return () => {
      active = false;
      cleanup?.();
    };
  }, [reloadWindow]);

  return { windowId, state, setState, settings, setSettings, archivedTabs, loaded, reload };
}
