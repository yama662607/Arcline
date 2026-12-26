import { postToHost } from '../shared/frame-auth';
import { FRAME_MESSAGE } from '../core/frame-messages';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSidebarHost } from './hooks/use-sidebar-host';
import { debugWarn } from '../shared/debug-log';
import { useQuickSearch, type QuickSearchHit } from './hooks/use-quick-search';
import { matchFavoriteShortcut } from '../core/shortcut-keys';
import { buildSpaceBackgroundCss, primaryHueFromTheme } from '../core/space-theme';
import type { ImportedSidebar, PinnedNode, Space, SpaceTheme } from '../core/types';
import { QuickSearchBar, QuickSearchResults } from './components/QuickSearch';

import { useSidebarData } from '../shared/use-sidebar-data';
import { saveSettings, sendCommand } from '../shared/api';
import { ArchiveFan } from './components/ArchiveFan';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import { FavoritesGrid } from './components/FavoritesGrid';
import { NativeSidePanelChrome } from './components/NativeSidePanelChrome';
import { PinnedTree } from './components/PinnedTree';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal';
import { SpaceGlyph } from './components/SpaceGlyph';
import { SpaceModal } from './components/SpaceModal';
import { SpaceSwitcher } from './components/SpaceSwitcher';
import { SpaceThemeModal } from './components/SpaceThemeModal';
import { TemporaryTabs } from './components/TemporaryTabs';
import { UpdateNotice } from './components/UpdateNotice';
import { useScrollRestore } from './hooks/use-scroll-restore';
import { useSpaceSwipe } from './hooks/use-space-swipe';
import { useT } from '../shared/i18n';
import { buildSidebarMenus, type DialogState } from './sidebar-menus';
import { isImeComposing } from '../core/ime';

function isRestrictedTabUrl(url?: string): boolean {
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) {
    return /^https:\/\/chromewebstore\.google\.com\//i.test(url);
  }
  return !url.includes('/empty-space.html');
}

// Keep the browser call in the click or swipe event, before any await.
function openTemporaryPanel(windowId: number): void {
  if (!chrome.sidePanel?.open) return;
  const request = chrome.runtime
    .sendMessage({ arclineSetSidePanelMode: 'auto-fallback' })
    .catch(debugWarn('sidebar: set side panel mode'));
  void chrome.sidePanel.open({ windowId }).catch(async (error: unknown) => {
    debugWarn('sidebar: sidePanel.open')(error);
    const reply = (await request) as { requestId?: string } | undefined;
    if (reply?.requestId) {
      await chrome.runtime
        .sendMessage({ arclineSidePanelOpenFailed: reply.requestId })
        .catch(debugWarn('sidebar: reset failed open'));
    }
  });
}

export function App() {
  const t = useT();
  const { windowId, state, setState, settings, setSettings, archivedTabs, reload } = useSidebarData(
    { reconcileOnMount: true },
  );
  const search = useQuickSearch(state, archivedTabs);
  const { query, searchOpen, setQuery, setSearchOpen, searchInputRef } = search;
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingSpace, setRenamingSpace] = useState(false);
  // At most one centered <dialog> is open at a time.
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [previewTheme, setPreviewTheme] = useState<SpaceTheme | null>(null);
  const [archiveFanOpen, setArchiveFanOpen] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [folderPeekOpen, setFolderPeekOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [spaceAnimDir, setSpaceAnimDir] = useState<'left' | 'right' | null>(null);

  const spaceModal = dialog?.kind === 'space' ? dialog.target : null;
  const themeModalSpace = dialog?.kind === 'theme' ? dialog.space : null;
  const settingsOpen = dialog?.kind === 'settings';
  const settingsTab: SettingsTabId = dialog?.kind === 'settings' ? dialog.tab : 'general';
  const openSettings = useCallback((tab: SettingsTabId) => {
    setDialog({ kind: 'settings', tab });
  }, []);
  /** Closes `kind` only if it is still the open dialog (late close callbacks must not close a newer one). */
  const closeDialog = useCallback((kind: DialogState['kind']) => {
    setDialog((current) => (current?.kind === kind ? null : current));
  }, []);

  const mainScrollRef = useRef<HTMLElement>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const spaceAnimTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A folder preview keeps the overlay open but must not block the two-finger Space swipe.
  const gestureLocked = Boolean(
    menu ||
      spaceModal ||
      themeModalSpace ||
      settingsOpen ||
      archiveFanOpen ||
      renamingId ||
      renamingSpace ||
      isDragging ||
      searchOpen,
  );
  const overlayLocked = gestureLocked || folderPeekOpen;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = undefined;
      setToast(null);
    }, 1850);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (spaceAnimTimerRef.current) clearTimeout(spaceAnimTimerRef.current);
    };
  }, []);

  const scrollKey =
    windowId !== null && state.activeSpaceId ? `${windowId}:${state.activeSpaceId}` : null;

  const { handleMainScroll, flushScrollTop } = useScrollRestore({
    scrollRef: mainScrollRef,
    scrollKey,
    paused: Boolean(query.trim()),
    ready: state.spaces.length > 0,
  });

  const activeSpaceIndex = useMemo(() => {
    const idx = state.spaces.findIndex((s) => s.id === state.activeSpaceId);
    return Math.max(idx, 0);
  }, [state.spaces, state.activeSpaceId]);

  const activeSpace: Space | undefined = state.spaces[activeSpaceIndex] ?? state.spaces[0];

  const activeTheme = previewTheme ?? activeSpace?.theme;
  const {
    isOverlay,
    isStandaloneNativeSidePanel,
    docked,
    stageInset,
    stageExpanded,
    shellRef,
    hostSidebarWidth,
    setHostSidebarWidth,
    flyoutLeft,
    flyoutTop,
    peekFits,
    resolvedScheme,
  } = useSidebarHost({
    settings,
    activeTheme,
    activeHue: activeSpace?.hue,
    previewTheme,
    drawn: activeSpace !== undefined,
    needsStage: Boolean(dialog || menu || folderPeekOpen),
    overlayLocked,
    setIsDragging,
  });

  const runCmd = useCallback(
    async <T = unknown>(cmd: Parameters<typeof sendCommand>[0]): Promise<T> => {
      const result = await sendCommand<T>(cmd);
      await reload();
      return result;
    },
    [windowId, reload],
  );

  const triggerSpaceSlide = useCallback((dir: 'left' | 'right') => {
    setSpaceAnimDir(dir);
    if (spaceAnimTimerRef.current) clearTimeout(spaceAnimTimerRef.current);
    spaceAnimTimerRef.current = setTimeout(() => {
      spaceAnimTimerRef.current = undefined;
      setSpaceAnimDir(null);
    }, 240);
  }, []);

  const switchToSpace = useCallback(
    (targetSpaceId: string) => {
      if (windowId === null || !activeSpace || targetSpaceId === activeSpace.id) return;
      const targetIdx = state.spaces.findIndex((s) => s.id === targetSpaceId);
      const targetSpace = state.spaces[targetIdx];
      if (targetIdx >= 0 && targetIdx !== activeSpaceIndex) {
        triggerSpaceSlide(targetIdx > activeSpaceIndex ? 'right' : 'left');
      }
      setRenamingSpace(false);
      if (targetSpace) {
        const destTabId = targetSpace.lastActiveTabId ?? targetSpace.tabIds.at(-1);
        const targetTab = destTabId !== undefined ? state.tabs.get(destTabId) : undefined;
        const activeTabObj =
          state.activeTabId !== undefined ? state.tabs.get(state.activeTabId) : undefined;
        const effectiveUrl =
          targetTab?.url ?? (!settings.openEmptySpacePage ? activeTabObj?.url : undefined);

        // When swiping/switching from the floating overlay into a Space whose active tab is a
        // restricted page (e.g. brave://extensions), open the native Side Panel synchronously
        // within the wheel/click gesture so the sidebar remains seamlessly visible!
        if (isOverlay && isRestrictedTabUrl(effectiveUrl)) {
          openTemporaryPanel(windowId);
        }

        const hasRealTabs =
          (targetTab !== undefined && !targetTab.url.includes('/empty-space.html')) ||
          targetSpace.tabIds.some((tid) => {
            const tabEntry = state.tabs.get(tid);
            return tabEntry !== undefined && !tabEntry.url.includes('/empty-space.html');
          });
        if (!hasRealTabs) {
          showToast(
            settings.openEmptySpacePage
              ? t('sidebar.toast.switchedColorPage', { name: targetSpace.name })
              : t('sidebar.toast.switchedNoTabs', { name: targetSpace.name }),
          );
        }
      }
      void runCmd({
        type: 'switchSpace',
        windowId,
        spaceId: targetSpaceId,
        keepOverlayOpen: isOverlay || isStandaloneNativeSidePanel,
      });
    },
    [
      windowId,
      activeSpace,
      state.spaces,
      state.tabs,
      state.activeTabId,
      activeSpaceIndex,
      settings.openEmptySpacePage,
      isOverlay,
      isStandaloneNativeSidePanel,
      triggerSpaceSlide,
      showToast,
      runCmd,
      t,
    ],
  );

  // Two-finger horizontal trackpad Space swipe
  const swipe = useSpaceSwipe({
    spaces: state.spaces,
    activeIndex: activeSpaceIndex,
    locked: gestureLocked,
    enabled: settings.swipeToSwitchSpace,
    switchToSpace,
    shellRef,
    fallbackWidth: hostSidebarWidth,
  });

  const openRestrictedSidePanelIfNeeded = useCallback(
    (url?: string) => {
      if (!isOverlay || windowId === null || !isRestrictedTabUrl(url)) return;
      openTemporaryPanel(windowId);
      postToHost({ type: FRAME_MESSAGE.overlayClose });
    },
    [isOverlay, windowId],
  );

  const handleToggleSidebarMode = useCallback(() => {
    if (windowId === null) return;
    if (isOverlay) {
      void saveSettings({ ...settings, sidebarDocked: !settings.sidebarDocked });
      return;
    }
    // Brave collapses the native side panel. Leave the document painted until that finishes.
    chrome.runtime
      ?.sendMessage?.({ arclineCloseNativeSidePanel: { windowId } })
      .catch(debugWarn('sidebar: close side panel'));
  }, [isOverlay, settings, windowId]);

  const activateTabWithFallback = useCallback(
    (tabId: number, url?: string) => {
      if (windowId === null) return;
      openRestrictedSidePanelIfNeeded(url);
      void runCmd({ type: 'activateTab', windowId, tabId });
    },
    [windowId, openRestrictedSidePanelIfNeeded, runCmd],
  );

  const openSearchHit = useCallback(
    (hit: QuickSearchHit) => {
      if (windowId === null || !activeSpace) return;
      openRestrictedSidePanelIfNeeded(hit.url);
      if (hit.kind === 'favorite') {
        void runCmd({ type: 'openFavorite', windowId, favoriteId: String(hit.id) });
      } else if (hit.kind === 'pin') {
        void runCmd({ type: 'openPin', windowId, pinId: String(hit.id) });
      } else if (hit.kind === 'archived') {
        void runCmd({
          type: 'restoreArchived',
          windowId,
          spaceId: activeSpace.id,
          archiveId: String(hit.id),
        });
      } else {
        activateTabWithFallback(Number(hit.id), hit.url);
      }
      setQuery('');
      setSearchOpen(false);
    },
    [windowId, activeSpace, openRestrictedSidePanelIfNeeded, runCmd, activateTabWithFallback],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (!settingsOpen && windowId !== null) {
        const matchedUrl = matchFavoriteShortcut(e, settings.favoriteShortcuts);
        if (matchedUrl) {
          e.preventDefault();
          void sendCommand({ type: 'openFavoriteByUrl', windowId, url: matchedUrl });
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      } else if (e.key === 'Escape' && (query || searchOpen)) {
        setQuery('');
        setSearchOpen(false);
        searchInputRef.current?.blur();
      } else if (e.key === 'Escape' && isOverlay && !overlayLocked && window.parent !== window) {
        postToHost({ type: FRAME_MESSAGE.overlayClose });
      } else if (
        e.key === 'Escape' &&
        isStandaloneNativeSidePanel &&
        !overlayLocked &&
        windowId !== null
      ) {
        void sendCommand({ type: 'closeNativeSidePanel', windowId });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    query,
    searchOpen,
    isOverlay,
    isStandaloneNativeSidePanel,
    overlayLocked,
    settingsOpen,
    windowId,
    settings.favoriteShortcuts,
  ]);

  if (windowId === null || !activeSpace) {
    return (
      <div
        className="flex h-full items-center justify-center text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        Loading Arcline...
      </div>
    );
  }

  const menus = buildSidebarMenus({
    isOverlay,
    stageInset,
    stageExpanded,
    showToast,
    t,
    runCmd,
    windowId,
    state,
    activeSpace,
    setMenu,
    setRenamingId,
    setDialog,
    setState,
    setRenamingSpace,
    openSettings,
  });
  const {
    handleModalDismiss,
    handleDropOnFavorites,
    handleDropOnPinnedParent,
    handleDropOnTemporary,
    handleDropOnSpace,
    openFavoriteMenu,
    openPinMenu,
    openFolderMenu,
    openTabMenu,
    openSpaceMenu,
    openBlankAreaMenu,
  } = menus;

  const activeTab = state.activeTabId !== undefined ? state.tabs.get(state.activeTabId) : undefined;

  const customBackground = activeTheme
    ? buildSpaceBackgroundCss(activeTheme, resolvedScheme, isOverlay && !docked)
    : undefined;
  const grainOpacity = activeTheme ? Math.min(0.32, (activeTheme.grain / 100) * 0.28) : 0;

  const swipeTargetSpace =
    swipe.dragging && swipe.direction !== 0
      ? state.spaces[activeSpaceIndex + swipe.direction]
      : undefined;

  const shell = (
    <div
      ref={shellRef}
      className="arcline-shell flex h-full flex-col"
      data-arcline-ready="true"
      data-arcline-mode={isOverlay ? (docked ? 'docked' : 'overlay') : 'sidepanel'}
      data-active-space={activeSpace.name}
      style={customBackground ? { backgroundImage: customBackground } : undefined}
    >
      {grainOpacity > 0.01 && (
        <div aria-hidden="true" className="arcline-grain-layer" style={{ opacity: grainOpacity }} />
      )}

      {/* Viewport-Safe Centered Space Swipe Preview Pill (never overflows sidebar, follows Light/Dark mode) */}
      {swipeTargetSpace && Math.abs(swipe.offset) > 10 && (
        <div
          aria-hidden="true"
          data-swipe-preview-pill="true"
          className="arcline-swipe-pill"
          style={{
            opacity: Math.min(1, Math.abs(swipe.progress) * 3.4),
          }}
        >
          {swipe.direction < 0 && <ChevronLeft size={12} className="shrink-0 opacity-70" />}
          <SpaceGlyph icon={swipeTargetSpace.icon} size={12} />
          <span className="truncate">{swipeTargetSpace.name}</span>
          {swipe.direction > 0 && <ChevronRight size={12} className="shrink-0 opacity-70" />}
        </div>
      )}

      <QuickSearchBar
        search={search}
        openSearchHit={openSearchHit}
        activeTab={activeTab}
        showTopBar={settings.showTopBar}
        showToast={showToast}
      />

      {/* Global Favorites Grid — authentic 4-column Arc tiles */}
      <FavoritesGrid
        favorites={state.favorites}
        tabs={state.tabs}
        activeTabId={state.activeTabId}
        onOpen={(favoriteId) => {
          const fav = state.favorites.find((f) => f.id === favoriteId);
          const live = fav?.tabId !== undefined ? state.tabs.get(fav.tabId) : undefined;
          openRestrictedSidePanelIfNeeded(live?.url ?? fav?.url);
          void runCmd({ type: 'openFavorite', windowId, favoriteId });
        }}
        onUnload={(favoriteId) => void runCmd({ type: 'unloadFavorite', windowId, favoriteId })}
        onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
        onAddActiveTab={() => {
          if (state.activeTabId !== undefined) {
            void runCmd({ type: 'addFavorite', windowId, tabId: state.activeTabId });
            showToast(t('common.toast.addedToFavorites'));
          }
        }}
        onDropPayload={handleDropOnFavorites}
        onContextMenu={openFavoriteMenu}
        onGestureLock={setIsDragging}
      />

      {/* Main scrollable area with Space swipe stage + empty-area context menu */}
      <main
        ref={mainScrollRef}
        className="arcline-scroll relative flex min-h-0 flex-1 flex-col"
        onScroll={handleMainScroll}
        onPointerDown={flushScrollTop}
        onContextMenu={openBlankAreaMenu}
      >
        {query.trim() ? (
          <QuickSearchResults search={search} openSearchHit={openSearchHit} />
        ) : (
          <div
            className={`arcline-space-stage flex flex-1 flex-col ${
              spaceAnimDir === 'right'
                ? 'arcline-space-enter-right'
                : spaceAnimDir === 'left'
                  ? 'arcline-space-enter-left'
                  : ''
            }`}
            style={{
              transform:
                swipe.offset !== 0 ? `translate3d(${Math.round(swipe.offset)}px, 0, 0)` : undefined,
              opacity: swipe.dragging ? Math.max(0.72, 1 - Math.abs(swipe.progress) * 0.45) : 1,
              transition: swipe.dragging
                ? 'none'
                : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 160ms ease',
            }}
          >
            <PinnedTree
              spaceId={activeSpace.id}
              spaceName={activeSpace.name}
              spaceIcon={activeSpace.icon}
              nodes={activeSpace.pinned}
              tabs={state.tabs}
              activeTabId={state.activeTabId}
              openFolders={state.openFolders}
              showOpenInCollapsedFolders={settings.showOpenInCollapsedFolders}
              renamingId={renamingId}
              renamingSpace={renamingSpace}
              onStartRenameSpace={() => setRenamingSpace(true)}
              onFinishRenameSpace={(nextName) => {
                setRenamingSpace(false);
                if (nextName?.trim() && nextName.trim() !== activeSpace.name) {
                  void runCmd({
                    type: 'updateSpace',
                    spaceId: activeSpace.id,
                    name: nextName.trim(),
                  });
                  showToast(t('sidebar.toast.spaceRenamed', { name: nextName.trim() }));
                }
              }}
              onOpenIconPicker={() => menus.editIcon(activeSpace)}
              onSpaceHeaderContextMenu={(e) => openSpaceMenu(e, activeSpace)}
              onFinishRename={(id, nextTitle) => {
                setRenamingId(null);
                if (nextTitle?.trim()) {
                  void runCmd({ type: 'renameBookmark', id, title: nextTitle.trim() });
                }
              }}
              onToggleFolder={menus.toggleFolder}
              onOpenPin={(pinId) => {
                const findPinUrl = (nodes: PinnedNode[]): string | undefined => {
                  for (const n of nodes) {
                    if (n.kind === 'pin' && n.id === pinId) {
                      const live = n.tabId !== undefined ? state.tabs.get(n.tabId) : undefined;
                      return live?.url ?? n.url;
                    }
                    if (n.kind === 'folder') {
                      const hit = findPinUrl(n.children);
                      if (hit) return hit;
                    }
                  }
                  return undefined;
                };
                openRestrictedSidePanelIfNeeded(findPinUrl(activeSpace.pinned));
                void runCmd({ type: 'openPin', windowId, pinId });
              }}
              onUnloadPin={(pinId) => void runCmd({ type: 'unloadPin', windowId, pinId })}
              onUnpin={(pinId) => {
                void runCmd({ type: 'deleteBookmark', windowId, id: pinId });
                showToast(t('common.toast.unpinned'));
              }}
              onResetPin={(pinId) => {
                void runCmd({ type: 'resetPin', windowId, pinId });
                showToast(t('sidebar.toast.pinReset'));
              }}
              onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
              onCreateFolder={menus.createFolder}
              onOpenTheme={() => setDialog({ kind: 'theme', space: activeSpace })}
              onPinActiveTab={(parentId) => {
                if (state.activeTabId !== undefined) {
                  void runCmd({
                    type: 'pinTab',
                    windowId,
                    tabId: state.activeTabId,
                    parentId,
                  });
                  showToast(t('common.toast.pinned'));
                }
              }}
              onDropOnParent={handleDropOnPinnedParent}
              onPinContextMenu={openPinMenu}
              onFolderContextMenu={openFolderMenu}
              flyoutLeft={flyoutLeft}
              flyoutTop={flyoutTop}
              onPeekActive={setFolderPeekOpen}
              peekDisabled={Boolean(
                menu ||
                  settingsOpen ||
                  spaceModal ||
                  themeModalSpace ||
                  swipe.dragging ||
                  isDragging,
              )}
              peekFits={peekFits}
            />

            <TemporaryTabs
              spaceId={activeSpace.id}
              tabIds={activeSpace.tabIds}
              tabs={state.tabs}
              activeTabId={state.activeTabId}
              onActivate={activateTabWithFallback}
              onClose={(tabId) => void runCmd({ type: 'closeTab', windowId, tabId })}
              onPin={(tabId) => {
                void runCmd({ type: 'pinTab', windowId, tabId, parentId: activeSpace.id });
                showToast(t('common.toast.pinned'));
              }}
              onToggleMute={(tabId) => void runCmd({ type: 'toggleMuteTab', tabId })}
              onNewTab={() => void runCmd({ type: 'openTab', windowId, spaceId: activeSpace.id })}
              onClearAll={() => {
                const count = activeSpace.tabIds.length;
                void runCmd({ type: 'clearSpaceTabs', windowId, spaceId: activeSpace.id });
                if (count > 0)
                  showToast(
                    t(
                      count === 1
                        ? 'sidebar.toast.closedTempTabsOne'
                        : 'sidebar.toast.closedTempTabsOther',
                      { count },
                    ),
                  );
              }}
              onDropPayload={handleDropOnTemporary}
              onContextMenu={openTabMenu}
            />
          </div>
        )}
      </main>

      <UpdateNotice
        picturesOn={settings.switcherPreviews}
        onTurnOffPictures={() => {
          const next = { ...settings, switcherPreviews: false };
          setSettings(next);
          void saveSettings(next);
        }}
      />

      {/* Non-intrusive Action Confirmation Toast */}
      {toast && (
        <output aria-live="polite" className="arcline-toast">
          <Check size={12} style={{ color: 'var(--accent)' }} />
          <span className="truncate">{toast}</span>
        </output>
      )}

      {/* Arc-style Archive Fan popover rising above the bottom-left Archive button */}
      <ArchiveFan
        open={archiveFanOpen}
        archivedTabs={archivedTabs}
        onClose={() => setArchiveFanOpen(false)}
        onRestore={(archiveId) => {
          void runCmd({ type: 'restoreArchived', windowId, spaceId: activeSpace.id, archiveId });
          showToast(t('sidebar.toast.archiveRestored'));
        }}
        onRemove={(archiveId) => void runCmd({ type: 'removeArchived', archiveId })}
        onOpenAll={() => {
          openSettings('archive');
        }}
      />

      {/* Bottom Arc-style Space Switcher */}
      <SpaceSwitcher
        spaces={state.spaces}
        activeSpaceId={activeSpace.id}
        docked={!isOverlay || settings.sidebarDocked}
        archiveFanOpen={archiveFanOpen}
        archivedCount={archivedTabs.length}
        onSelect={switchToSpace}
        onCreate={() => setDialog({ kind: 'space', target: { mode: 'create' } })}
        onToggleArchiveFan={() => setArchiveFanOpen((prev) => !prev)}
        onToggleSidebarMode={handleToggleSidebarMode}
        onOpenSettings={() => {
          setArchiveFanOpen(false);
          openSettings('general');
        }}
        onMoveSpace={(spaceId, index) => void runCmd({ type: 'moveSpace', spaceId, index })}
        onDropOnSpace={handleDropOnSpace}
        onSpaceContextMenu={openSpaceMenu}
      />

      {/* Native Popover Context Menu (overflows sidebar freely in overlay stage mode) */}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />

      {/* Native <dialog> Modals (centered in full browser window in overlay mode) */}
      <SpaceModal
        target={spaceModal}
        sidebarWidthPx={hostSidebarWidth}
        onClose={(meta) => {
          closeDialog('space');
          handleModalDismiss(meta);
        }}
        onSubmit={({ name, hue, icon }) => {
          if (spaceModal?.mode === 'edit' && spaceModal.spaceId) {
            void runCmd({ type: 'updateSpace', spaceId: spaceModal.spaceId, name, hue, icon });
            showToast(t('sidebar.toast.spaceUpdated', { name }));
          } else {
            void runCmd({
              type: 'createSpace',
              windowId,
              name,
              hue,
              icon: icon || undefined,
            });
            showToast(t('sidebar.toast.spaceCreated', { name }));
          }
        }}
      />

      <SpaceThemeModal
        space={themeModalSpace}
        sidebarWidthPx={hostSidebarWidth}
        onPreview={setPreviewTheme}
        onClose={(meta) => {
          closeDialog('theme');
          handleModalDismiss(meta);
        }}
        onSave={(spaceId, theme) => {
          void runCmd({
            type: 'updateSpace',
            spaceId,
            hue: primaryHueFromTheme(theme),
            theme,
          });
          showToast(t('sidebar.toast.themeApplied'));
        }}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        archivedTabs={archivedTabs}
        sidebarState={state}
        sidebarWidthPx={hostSidebarWidth}
        onClose={(meta) => {
          closeDialog('settings');
          handleModalDismiss(meta);
        }}
        onUpdateSettings={(next) => {
          setSettings(next);
          void saveSettings(next);
        }}
        onRestoreArchived={(archiveId) => {
          void runCmd({ type: 'restoreArchived', windowId, spaceId: activeSpace.id, archiveId });
          showToast(t('sidebar.toast.archiveRestored'));
        }}
        onRemoveArchived={(archiveId) => void runCmd({ type: 'removeArchived', archiveId })}
        onClearArchive={() => {
          void runCmd({ type: 'clearArchive' });
          showToast(t('sidebar.toast.archiveCleared'));
        }}
        onConfirmImport={async (data: ImportedSidebar) => {
          await runCmd({ type: 'importArc', windowId, data });
          showToast(t('sidebar.toast.arcImported'));
        }}
      />
    </div>
  );

  if (!isStandaloneNativeSidePanel) return shell;
  return (
    <div className="arcline-native-frame">
      {shell}
      <NativeSidePanelChrome
        widthPx={hostSidebarWidth}
        onResizeWidth={setHostSidebarWidth}
        onCommitWidth={(nextWidth) => {
          const next = { ...settings, overlayWidthPx: nextWidth };
          setSettings(next);
          void saveSettings(next);
        }}
      />
    </div>
  );
}
