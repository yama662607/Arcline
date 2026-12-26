import { postToHost } from '../shared/frame-auth';
import { FRAME_MESSAGE } from '../core/frame-messages';
import {
  ArrowRightLeft,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  FolderPlus,
  Link2,
  Minus,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { debugWarn } from '../shared/debug-log';
import type { Translator } from '../core/i18n';
import type {
  Favorite,
  LiveTab,
  PinnedFolder,
  PinnedTab,
  SidebarState,
  Space,
} from '../core/types';
import type { sendCommand } from '../shared/api';
import { toggleFolderOpen } from '../shared/api';
import type { ContextMenuItem, ContextMenuState } from './components/ContextMenu';
import type { DragPayload } from './drag';
import type { SettingsTabId } from './components/SettingsModal';
import { SpaceGlyph } from './components/SpaceGlyph';
import type { SpaceModalTarget } from './components/SpaceModal';
import { downloadJson } from './download-json';

export type DialogState =
  | { kind: 'space'; target: SpaceModalTarget }
  | { kind: 'theme'; space: Space }
  | { kind: 'settings'; tab: SettingsTabId };

function escapeMarkdownLinkTitle(title: string): string {
  return title.replaceAll('[', '\\[').replaceAll(']', '\\]');
}

export interface SidebarMenuContext {
  isOverlay: boolean;
  /** Gap around the hover sidebar that disappears while its frame covers the window. */
  stageInset: number;
  stageExpanded: boolean;
  showToast: (message: string) => void;
  t: Translator;
  runCmd: <T = unknown>(cmd: Parameters<typeof sendCommand>[0]) => Promise<T>;
  windowId: number;
  state: SidebarState;
  activeSpace: Space;
  setMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  setRenamingId: Dispatch<SetStateAction<string | null>>;
  setDialog: Dispatch<SetStateAction<DialogState | null>>;
  setState: Dispatch<SetStateAction<SidebarState>>;
  setRenamingSpace: Dispatch<SetStateAction<boolean>>;
  openSettings: (tab: SettingsTabId) => void;
}

export function moveSpaceItems(
  spaces: ReadonlyArray<Pick<Space, 'id' | 'name' | 'icon'>>,
  activeId: string,
  kind: 'pin' | 'folder' | 'tab',
  label: string,
  move: (spaceId: string) => void,
): ContextMenuItem[] {
  const others = spaces.filter((space) => space.id !== activeId);
  if (!others.length) return [];
  return [
    {
      kind: 'submenu',
      id: kind === 'pin' ? 'move-space' : `move-${kind}-space`,
      label,
      icon: <ArrowRightLeft size={13.5} />,
      items: others.map((space) => ({
        kind: 'action',
        id: kind === 'tab' ? `move-${space.id}` : `move-${kind}-${space.id}`,
        label: space.name,
        icon: <SpaceGlyph icon={space.icon} size={13} />,
        onSelect: () => move(space.id),
      })),
    },
  ];
}

export function buildSidebarMenus(ctx: SidebarMenuContext) {
  const {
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
  } = ctx;

  const menuPoint = (e: React.MouseEvent) => {
    // When overlay transitions from 6px-inset sidebar frame to 0-inset full viewport stage,
    // offset pointer coords by +6px so the menu pops at the exact right-clicked screen pixel.
    const offset = stageExpanded ? 0 : stageInset;
    return { x: e.clientX + offset, y: e.clientY + offset };
  };

  const copyText = (text: string, feedback: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => showToast(feedback))
      .catch((err: unknown) => {
        debugWarn('sidebar: clipboard.writeText')(err);
        showToast(t('common.toast.copyFailed'));
      });
  };

  const exportSingleSpace = (space: Space) => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      space: {
        name: space.name,
        hue: space.hue,
        icon: space.icon,
        theme: space.theme,
        pinned: space.pinned,
      },
    };
    const safeName = space.name.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-') || 'space';
    downloadJson(`arcline-space-${safeName}.json`, payload);
    showToast(t('sidebar.toast.exported', { name: space.name }));
  };

  const handleModalDismiss = (meta?: { backdropOutsideSidebar?: boolean }) => {
    if (isOverlay && meta?.backdropOutsideSidebar && window.parent !== window) {
      postToHost({ type: FRAME_MESSAGE.overlayClose });
    }
  };

  const handleDropOnFavorites = (payload: DragPayload, targetIndex?: number) => {
    if (payload.kind === 'favorite') {
      if (targetIndex !== undefined) {
        void runCmd({ type: 'moveFavorite', favoriteId: payload.id, index: targetIndex });
      }
    } else if (payload.kind === 'pin') {
      void runCmd({ type: 'favoritePin', windowId, pinId: payload.id, index: targetIndex });
      showToast(t('common.toast.addedToFavorites'));
    } else if (payload.kind === 'tab') {
      void runCmd({ type: 'addFavorite', windowId, tabId: payload.tabId, index: targetIndex });
      showToast(t('common.toast.addedToFavorites'));
    }
  };

  const handleDropOnPinnedParent = (payload: DragPayload, parentId: string, index?: number) => {
    if (payload.kind === 'pin' || payload.kind === 'folder' || payload.kind === 'favorite') {
      void runCmd({ type: 'moveNode', windowId, id: payload.id, parentId, index });
    } else if (payload.kind === 'tab') {
      void runCmd({ type: 'pinTab', windowId, tabId: payload.tabId, parentId, index });
      showToast(t('common.toast.pinned'));
    }
  };

  const handleDropOnTemporary = (payload: DragPayload, targetIndex?: number) => {
    if (payload.kind === 'tab') {
      void runCmd({
        type: 'moveTab',
        windowId,
        tabId: payload.tabId,
        spaceId: activeSpace.id,
        index: targetIndex,
      });
    } else if (payload.kind === 'pin') {
      void runCmd({
        type: 'unpin',
        windowId,
        pinId: payload.id,
        spaceId: activeSpace.id,
        index: targetIndex,
      });
      showToast(t('common.toast.unpinned'));
    }
  };

  const handleDropOnSpace = (payload: DragPayload, targetSpaceId: string) => {
    const targetSpace = state.spaces.find((s) => s.id === targetSpaceId);
    if (payload.kind === 'tab') {
      void runCmd({ type: 'moveTab', windowId, tabId: payload.tabId, spaceId: targetSpaceId });
      if (targetSpace) showToast(t('common.toast.movedTo', { name: targetSpace.name }));
    } else if (payload.kind === 'pin' || payload.kind === 'folder') {
      void runCmd({ type: 'moveNode', windowId, id: payload.id, parentId: targetSpaceId });
      if (targetSpace) showToast(t('common.toast.movedTo', { name: targetSpace.name }));
    }
  };

  const liveActions = (tabId: number, muted: boolean): ContextMenuItem[] => [
    {
      kind: 'action',
      id: 'reload',
      label: t('sidebar.menu.reload'),
      icon: <RefreshCw size={13.5} />,
      onSelect: () => void runCmd({ type: 'reloadTab', tabId }),
    },
    {
      kind: 'action',
      id: 'mute',
      label: muted ? t('sidebar.tab.unmute') : t('sidebar.menu.muteTab'),
      icon: muted ? <Volume2 size={13.5} /> : <VolumeX size={13.5} />,
      onSelect: () => void runCmd({ type: 'toggleMuteTab', tabId }),
    },
  ];
  const copyActions = (url: string, title: string, Icon: typeof Copy): ContextMenuItem[] => [
    {
      kind: 'action',
      id: 'copy',
      label: t('sidebar.menu.copyUrl'),
      icon: <Icon size={13.5} />,
      onSelect: () => copyText(url, t('common.toast.urlCopied')),
    },
    {
      kind: 'action',
      id: 'copy-md',
      label: t('sidebar.menu.copyMarkdown'),
      icon: <FileCode2 size={13.5} />,
      onSelect: () =>
        copyText(`[${escapeMarkdownLinkTitle(title)}](${url})`, t('common.toast.markdownCopied')),
    },
  ];
  const toggleFolder = (folderId: string) => {
    // Optimistic folder toggle for 0ms latency
    setState((prev) => {
      const next = new Set(prev.openFolders);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return { ...prev, openFolders: next };
    });
    void toggleFolderOpen(folderId);
  };
  const createFolder = (parentId: string) =>
    void runCmd({ type: 'createFolder', parentId, title: 'New Folder' }).then((id) => {
      if (typeof id === 'string') setRenamingId(id);
    });
  const editIcon = (space: Space) =>
    setDialog({
      kind: 'space',
      target: {
        mode: 'edit',
        spaceId: space.id,
        initialName: space.name,
        initialHue: space.hue,
        initialIcon: space.icon,
        initialFocus: 'icon',
      },
    });
  const openFavoriteMenu = (e: React.MouseEvent, fav: Favorite) => {
    const live = fav.tabId !== undefined ? state.tabs.get(fav.tabId) : undefined;
    const isOpen = live !== undefined;
    const navigatedAway = isOpen && Boolean(live.url && live.url !== fav.url);
    const pt = menuPoint(e);

    const items: ContextMenuItem[] = [
      {
        kind: 'action',
        id: 'open',
        label: isOpen ? t('sidebar.menu.goToTab') : t('sidebar.menu.open'),
        icon: <ExternalLink size={13.5} />,
        onSelect: () => void runCmd({ type: 'openFavorite', windowId, favoriteId: fav.id }),
      },
      ...(isOpen && fav.tabId !== undefined
        ? [
            ...liveActions(fav.tabId, live.muted),
            ...(navigatedAway
              ? [
                  {
                    kind: 'action' as const,
                    id: 'reset',
                    label: t('sidebar.menu.resetUrl'),
                    icon: <RotateCcw size={13.5} />,
                    onSelect: () => {
                      void runCmd({ type: 'resetFavorite', windowId, favoriteId: fav.id });
                      showToast(t('sidebar.toast.urlReset'));
                    },
                  },
                  {
                    kind: 'action' as const,
                    id: 'replace-url',
                    label: t('sidebar.menu.updateFavoriteUrl'),
                    icon: <Link2 size={13.5} />,
                    onSelect: () => {
                      void runCmd({ type: 'replaceFavoriteUrl', windowId, favoriteId: fav.id });
                      showToast(t('sidebar.toast.favoriteUrlUpdated'));
                    },
                  },
                ]
              : []),
            {
              kind: 'action' as const,
              id: 'unload',
              label: t('sidebar.menu.closeTabKeepFavorite'),
              icon: <Minus size={13.5} />,
              onSelect: () => void runCmd({ type: 'unloadFavorite', windowId, favoriteId: fav.id }),
            },
          ]
        : []),
      { kind: 'separator' },
      ...copyActions(live?.url || fav.url, live?.title || fav.title, Copy),
      {
        kind: 'action',
        id: 'to-space',
        label: t('sidebar.menu.moveToSpacePinned', { name: activeSpace.name }),
        icon: <Pin size={13.5} />,
        onSelect: () => {
          void runCmd({ type: 'moveNode', windowId, id: fav.id, parentId: activeSpace.id });
          showToast(t('common.toast.movedTo', { name: activeSpace.name }));
        },
      },
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'remove',
        label: t('sidebar.menu.removeFavorite'),
        icon: <Trash2 size={13.5} />,
        danger: true,
        onSelect: () => void runCmd({ type: 'removeFavorite', windowId, favoriteId: fav.id }),
      },
    ];

    setMenu({ x: pt.x, y: pt.y, items });
  };

  const openPinMenu = (e: React.MouseEvent, pin: PinnedTab) => {
    const live = pin.tabId !== undefined ? state.tabs.get(pin.tabId) : undefined;
    const isOpen = live !== undefined;
    const navigatedAway = isOpen && Boolean(live.url && live.url !== pin.url);
    const pt = menuPoint(e);

    const items: ContextMenuItem[] = [
      {
        kind: 'action',
        id: 'open',
        label: isOpen ? t('sidebar.menu.goToTab') : t('sidebar.menu.open'),
        icon: <ExternalLink size={13.5} />,
        onSelect: () => void runCmd({ type: 'openPin', windowId, pinId: pin.id }),
      },
      ...(isOpen && pin.tabId !== undefined
        ? [
            ...liveActions(pin.tabId, live.muted),
            ...(navigatedAway
              ? [
                  {
                    kind: 'action' as const,
                    id: 'reset',
                    label: t('sidebar.menu.resetUrl'),
                    icon: <RotateCcw size={13.5} />,
                    onSelect: () => {
                      void runCmd({ type: 'resetPin', windowId, pinId: pin.id });
                      showToast(t('sidebar.toast.pinReset'));
                    },
                  },
                  {
                    kind: 'action' as const,
                    id: 'replace-url',
                    label: t('sidebar.menu.updatePinUrl'),
                    icon: <Link2 size={13.5} />,
                    onSelect: () => {
                      void runCmd({ type: 'replacePinUrl', windowId, pinId: pin.id });
                      showToast(t('sidebar.toast.pinUrlUpdated'));
                    },
                  },
                ]
              : []),
            {
              kind: 'action' as const,
              id: 'unload',
              label: t('sidebar.menu.closeTabKeepPin'),
              icon: <Minus size={13.5} />,
              onSelect: () => void runCmd({ type: 'unloadPin', windowId, pinId: pin.id }),
            },
          ]
        : []),
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'fav',
        label: t('sidebar.menu.addToFavorites'),
        icon: <Star size={13.5} />,
        onSelect: () => {
          void runCmd({ type: 'favoritePin', windowId, pinId: pin.id });
          showToast(t('common.toast.addedToFavorites'));
        },
      },
      {
        kind: 'action',
        id: 'rename',
        label: t('sidebar.menu.rename'),
        icon: <Pencil size={13.5} />,
        onSelect: () => setRenamingId(pin.id),
      },
      ...copyActions(live?.url || pin.url, pin.title, Copy),
      ...moveSpaceItems(
        state.spaces,
        activeSpace.id,
        'pin',
        t('sidebar.menu.moveToOtherSpace'),
        (spaceId) => handleDropOnSpace({ kind: 'pin', id: pin.id }, spaceId),
      ),
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'unpin',
        label: t('sidebar.menu.unpinToTemp'),
        icon: <PinOff size={13.5} />,
        onSelect: () =>
          void runCmd({ type: 'unpin', windowId, pinId: pin.id, spaceId: activeSpace.id }),
      },
      {
        kind: 'action',
        id: 'delete',
        label: t('sidebar.menu.delete'),
        icon: <Trash2 size={13.5} />,
        danger: true,
        onSelect: () => void runCmd({ type: 'deleteBookmark', windowId, id: pin.id }),
      },
    ];

    setMenu({ x: pt.x, y: pt.y, items });
  };

  const openFolderMenu = (e: React.MouseEvent, folder: PinnedFolder) => {
    const isOpen = state.openFolders.has(folder.id);
    const pt = menuPoint(e);

    const items: ContextMenuItem[] = [
      {
        kind: 'action',
        id: 'toggle',
        label: isOpen ? t('sidebar.menu.folderCollapse') : t('sidebar.menu.folderExpand'),
        icon: <FolderOpen size={13.5} />,
        onSelect: () => toggleFolder(folder.id),
      },
      {
        kind: 'action',
        id: 'open-all',
        label: t('sidebar.menu.folderOpenAll'),
        icon: <ExternalLink size={13.5} />,
        disabled: folder.children.length === 0,
        onSelect: () => {
          void runCmd<number>({ type: 'openFolderPins', windowId, folderId: folder.id }).then(
            (count) => {
              if (count > 0)
                showToast(
                  t(count === 1 ? 'sidebar.toast.openedTabsOne' : 'sidebar.toast.openedTabsOther', {
                    count,
                  }),
                );
            },
          );
        },
      },
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'pin-active',
        label: t('sidebar.menu.folderPinHere'),
        icon: <Pin size={13.5} />,
        disabled: state.activeTabId === undefined,
        onSelect: () => {
          if (state.activeTabId !== undefined) {
            void runCmd({
              type: 'pinTab',
              windowId,
              tabId: state.activeTabId,
              parentId: folder.id,
            });
            showToast(t('sidebar.toast.pinnedToFolder', { name: folder.title }));
          }
        },
      },
      {
        kind: 'action',
        id: 'new-sub',
        label: t('sidebar.menu.newSubfolder'),
        icon: <FolderPlus size={13.5} />,
        onSelect: () => createFolder(folder.id),
      },
      {
        kind: 'action',
        id: 'rename',
        label: t('sidebar.menu.renameFolder'),
        icon: <Pencil size={13.5} />,
        onSelect: () => setRenamingId(folder.id),
      },
      ...moveSpaceItems(
        state.spaces,
        activeSpace.id,
        'folder',
        t('sidebar.menu.moveToOtherSpace'),
        (spaceId) => handleDropOnSpace({ kind: 'folder', id: folder.id }, spaceId),
      ),
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'delete',
        label: t('sidebar.menu.deleteFolder'),
        icon: <Trash2 size={13.5} />,
        danger: true,
        onSelect: () => void runCmd({ type: 'deleteBookmark', windowId, id: folder.id }),
      },
    ];

    setMenu({ x: pt.x, y: pt.y, items });
  };

  const openTabMenu = (e: React.MouseEvent, tab: LiveTab) => {
    const hasOtherTempTabs = activeSpace.tabIds.filter((id) => id !== tab.id).length > 0;
    const pt = menuPoint(e);

    const items: ContextMenuItem[] = [
      {
        kind: 'action',
        id: 'fav',
        label: t('sidebar.menu.addToFavorites'),
        icon: <Star size={13.5} />,
        onSelect: () => {
          void runCmd({ type: 'addFavorite', windowId, tabId: tab.id });
          showToast(t('common.toast.addedToFavorites'));
        },
      },
      {
        kind: 'action',
        id: 'pin',
        label: t('sidebar.menu.pinToSpace', { name: activeSpace.name }),
        icon: <Pin size={13.5} />,
        onSelect: () => {
          void runCmd({
            type: 'pinTab',
            windowId,
            tabId: tab.id,
            parentId: activeSpace.id,
          });
          showToast(t('common.toast.pinned'));
        },
      },
      { kind: 'separator' },
      ...liveActions(tab.id, tab.muted),
      {
        kind: 'action',
        id: 'duplicate',
        label: t('sidebar.menu.duplicateTab'),
        icon: <Copy size={13.5} />,
        onSelect: () => void runCmd({ type: 'duplicateTab', windowId, tabId: tab.id }),
      },
      ...copyActions(tab.url, tab.title, Link2),
      ...moveSpaceItems(
        state.spaces,
        activeSpace.id,
        'tab',
        t('sidebar.menu.moveToOtherSpace'),
        (spaceId) => handleDropOnSpace({ kind: 'tab', tabId: tab.id }, spaceId),
      ),
      { kind: 'separator' },
      ...(hasOtherTempTabs
        ? [
            {
              kind: 'action' as const,
              id: 'close-others',
              label: t('sidebar.menu.closeOtherTemp'),
              icon: <Minus size={13.5} />,
              onSelect: () => {
                void runCmd<number>({
                  type: 'closeOtherSpaceTabs',
                  windowId,
                  spaceId: activeSpace.id,
                  keepTabId: tab.id,
                }).then((n) => {
                  if (n > 0)
                    showToast(
                      t(n === 1 ? 'sidebar.toast.closedTabsOne' : 'sidebar.toast.closedTabsOther', {
                        count: n,
                      }),
                    );
                });
              },
            },
          ]
        : []),
      {
        kind: 'action',
        id: 'close',
        label: t('sidebar.tab.close'),
        icon: <X size={13.5} />,
        danger: true,
        onSelect: () => void runCmd({ type: 'closeTab', windowId, tabId: tab.id }),
      },
    ];

    setMenu({ x: pt.x, y: pt.y, items });
  };

  const openSpaceMenu = (e: React.MouseEvent, space: Space) => {
    const pt = menuPoint(e);
    const isCurrent = space.id === activeSpace.id;

    setMenu({
      x: pt.x,
      y: pt.y,
      items: [
        { kind: 'label', id: 'space-hdr', text: space.name },
        {
          kind: 'action',
          id: 'theme',
          label: t('sidebar.menu.editTheme'),
          icon: <Palette size={13.5} />,
          onSelect: () => setDialog({ kind: 'theme', space }),
        },
        {
          kind: 'action',
          id: 'icon',
          label: t('sidebar.menu.changeSpaceIcon'),
          icon: <Smile size={13.5} />,
          onSelect: () => editIcon(space),
        },
        {
          kind: 'action',
          id: 'edit',
          label: t('sidebar.menu.renameSpace'),
          icon: <Pencil size={13.5} />,
          onSelect: () => {
            if (isCurrent) {
              setRenamingSpace(true);
            } else {
              setDialog({
                kind: 'space',
                target: {
                  mode: 'edit',
                  spaceId: space.id,
                  initialName: space.name,
                  initialHue: space.hue,
                  initialIcon: space.icon,
                },
              });
            }
          },
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'new-folder',
          label: t('sidebar.menu.newFolderInSpace'),
          icon: <FolderPlus size={13.5} />,
          onSelect: () => createFolder(space.id),
        },
        {
          kind: 'action',
          id: 'export-space',
          label: t('sidebar.menu.exportSpace'),
          icon: <Download size={13.5} />,
          onSelect: () => exportSingleSpace(space),
        },
        {
          kind: 'action',
          id: 'clear',
          label: t('sidebar.menu.closeAllTemp'),
          icon: <Minus size={13.5} />,
          disabled: space.tabIds.length === 0,
          onSelect: () => {
            const count = space.tabIds.length;
            void runCmd({ type: 'clearSpaceTabs', windowId, spaceId: space.id });
            showToast(
              t(
                count === 1
                  ? 'sidebar.toast.closedTempTabsOne'
                  : 'sidebar.toast.closedTempTabsOther',
                { count },
              ),
            );
          },
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'delete',
          label: t('sidebar.menu.deleteSpace'),
          icon: <Trash2 size={13.5} />,
          danger: true,
          disabled: state.spaces.length <= 1,
          onSelect: () => void runCmd({ type: 'deleteSpace', windowId, spaceId: space.id }),
        },
      ],
    });
  };

  const openBlankAreaMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const pt = menuPoint(e);
    setMenu({
      x: pt.x,
      y: pt.y,
      items: [
        {
          kind: 'action',
          id: 'new-tab',
          label: t('sidebar.menu.openNewTab'),
          icon: <Plus size={13.5} />,
          onSelect: () => void runCmd({ type: 'openTab', windowId, spaceId: activeSpace.id }),
        },
        {
          kind: 'action',
          id: 'new-folder',
          label: t('sidebar.pinned.newFolder'),
          icon: <FolderPlus size={13.5} />,
          onSelect: () => createFolder(activeSpace.id),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'theme',
          label: t('sidebar.menu.editTheme'),
          icon: <Palette size={13.5} />,
          onSelect: () => setDialog({ kind: 'theme', space: activeSpace }),
        },
        {
          kind: 'action',
          id: 'new-space',
          label: t('sidebar.menu.createSpace'),
          icon: <Sparkles size={13.5} />,
          onSelect: () => setDialog({ kind: 'space', target: { mode: 'create' } }),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'settings',
          label: t('sidebar.menu.openSettings'),
          icon: <SettingsIcon size={13.5} />,
          onSelect: () => {
            openSettings('general');
          },
        },
      ],
    });
  };

  return {
    toggleFolder,
    createFolder,
    editIcon,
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
  };
}
