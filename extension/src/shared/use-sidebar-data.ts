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
  const reloadRef = useRef<(() => Promise<void>) | null>(null);
  const reload = useCallback(async () => {
    await reloadRef.current?.();
  }, []);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let active = true;
    let lookup = 0;
    let bound: number | undefined;
    // Chrome preserves the document, including the extension iframe, across a tab move.
    const bindWindow = async () => {
      const request = ++lookup;
      const winId = await getCurrentWindowId();
      if (!active || request !== lookup || winId === bound) return;
      cleanup?.();
      if (bound !== undefined) {
        // Do not accept commands for the previous window while reconciling the new one.
        setWindowId(null);
        setState(EMPTY_STATE);
        setLoaded(false);
        reloadRef.current = null;
      }
      bound = winId;
      // Each attachment has a separate lifetime, even on A → B → A.
      let live = true;
      let initialized = false;
      let newerSettings: Settings | undefined;
      let newerArchive: ArchivedTab[] | undefined;
      let settingsRevision = 0;
      let archiveRevision = 0;
      type Patch = Parameters<typeof patchLiveTab>[2];
      let pending: Map<number, Patch> | undefined;

      const refreshSettings = async () => {
        const version = ++settingsRevision;
        const next = await loadSettings();
        if (!live || version !== settingsRevision) return;
        if (initialized) setSettings(next);
        else newerSettings = next;
      };
      const refreshArchive = async () => {
        const version = ++archiveRevision;
        const next = await loadArchivedTabs();
        if (!live || version !== archiveRevision) return;
        if (initialized) setArchivedTabs(next);
        else newerArchive = next;
      };
      const refreshState = async () => {
        // Live metadata may arrive after tabs.query while the bookmark snapshot is pending.
        const changes = new Map<number, Patch>();
        pending = changes;
        let next: SidebarState;
        try {
          next = await loadSidebarState(winId);
        } catch (error) {
          console.warn('[Arcline] loadSidebarState failed', error);
          if (initialized) {
            if (pending === changes) pending = undefined;
            return;
          }
          next = EMPTY_STATE;
        }
        if (!live || pending !== changes) return;
        pending = undefined;
        for (const [id, patch] of changes) next = patchLiveTab(next, id, patch);
        if (!initialized) {
          initialized = true;
          setWindowId(winId);
          setSettings(newerSettings ?? loadedSettings);
          setArchivedTabs(newerArchive ?? loadedArchive);
          setLoaded(true);
        }
        setState(next);
      };

      const unsubscribe = subscribeToWindowUpdates(winId, {
        onReload: () => {
          if (!live || !reloadRef.current) return;
          void refreshState();
          optionsRef.current.onReload?.();
        },
        onTabPatch: (id, patch) => {
          if (!live) return;
          if (pending) pending.set(id, { ...pending.get(id), ...patch });
          if (initialized) setState((prev) => patchLiveTab(prev, id, patch));
        },
        onSettingsChange: () => void refreshSettings().catch(debugWarn('sidebar-data: settings')),
        onArchiveChange: () => {
          void refreshArchive().catch(debugWarn('sidebar-data: archive refresh'));
          optionsRef.current.onArchiveChange?.();
        },
      });
      cleanup = () => {
        live = false;
        unsubscribe();
      };

      const [loadedSettings, loadedArchive] = await Promise.all([
        loadSettings(),
        loadArchivedTabs().catch(debugFallback('sidebar-data: archive', [] as ArchivedTab[])),
      ]);
      if (!live) return;
      if (optionsRef.current.reconcileOnMount) {
        await sendCommand({ type: 'reconcile', windowId: winId, recover: true }).catch(
          debugWarn('sidebar-data: reconcile'),
        );
      }
      if (!live) return;
      reloadRef.current = refreshState;
      await refreshState();
    };
    const identify = () => void bindWindow().catch(debugWarn('sidebar-data: window'));
    chrome.tabs.onAttached.addListener(identify);
    identify();

    return () => {
      active = false;
      chrome.tabs.onAttached.removeListener(identify);
      reloadRef.current = null;
      cleanup?.();
    };
  }, []);

  return { windowId, state, setState, settings, setSettings, archivedTabs, loaded, reload };
}
