import type { Command } from '../core/types';
import { activeSpaceOf, loadContext, spaceOfTab } from './context';
import { collapseOtherSpaces } from './groups';
import { SerialQueue } from './queue';
import { reconcile } from './reconcile';
import {
  dropTabActivity,
  getParkedTab,
  rememberActiveTab,
  setBinding,
  setLastPage,
  stampTabActivity,
  storage,
  unparkTab,
} from '../shared/storage';
import * as spaces from './space-commands';
import * as favorites from './favorite-commands';
import * as pins from './pin-commands';
import * as tabs from './tab-commands';
import * as archive from './archive-commands';
import * as imports from './import-commands';

export class Engine {
  private queue = new SerialQueue();
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private allTimer: ReturnType<typeof setTimeout> | undefined;

  run(command: Command): Promise<unknown> {
    return this.queue.run(() => this.execute(command));
  }

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    return this.queue.run(task);
  }

  reconcile(windowId: number, options?: { recover?: boolean }): Promise<void> {
    return this.enqueue(() => reconcile(windowId, options));
  }

  async reconcileAll(options: { recover?: boolean } = {}): Promise<void> {
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    for (const win of windows) {
      if (win.id !== undefined) await this.reconcile(win.id, options);
    }
  }

  scheduleReconcile(windowId: number | undefined, delay = 60): void {
    if (windowId === undefined || windowId < 0) return;
    const prev = this.timers.get(windowId);
    if (prev) clearTimeout(prev);
    this.timers.set(
      windowId,
      setTimeout(() => {
        this.timers.delete(windowId);
        this.reconcile(windowId).catch((err) => console.warn('[Arcline] reconcile failed', err));
      }, delay),
    );
  }

  scheduleReconcileAll(delay = 80): void {
    if (this.allTimer) clearTimeout(this.allTimer);
    this.allTimer = setTimeout(() => {
      this.allTimer = undefined;
      this.reconcileAll().catch((err) => console.warn('[Arcline] reconcileAll failed', err));
    }, delay);
  }

  onTabActivated(tabId: number, windowId: number): Promise<void> {
    return this.enqueue(async () => {
      await stampTabActivity([tabId]);
      const parked = await getParkedTab(windowId);
      const unparked =
        parked !== undefined && parked !== tabId && (await unparkTab(windowId)) !== undefined;
      const ctx = await loadContext(windowId);
      const tab = ctx.tabs.find((t) => t.id === tabId);
      const spaceId = tab ? spaceOfTab(ctx, tab) : undefined;
      if (spaceId) await rememberActiveTab(windowId, spaceId, tabId);
      if (spaceId && spaceId !== activeSpaceOf(ctx)) {
        this.scheduleReconcile(windowId, 0);
      } else if (unparked) {
        await collapseOtherSpaces(ctx, activeSpaceOf(ctx));
      }
    });
  }

  onTabUpdated(tabId: number, url: string | undefined, incognito: boolean): Promise<void> {
    if (!url) return Promise.resolve();
    return this.enqueue(async () => {
      await stampTabActivity([tabId]);
      const bindings = await storage.getBindings();
      const binding = bindings[tabId];
      // The last page is kept on disk, where nothing of an Incognito window goes.
      if (binding && !incognito) {
        await setLastPage(binding.id, url);
      }
    });
  }

  onTabRemoved(tabId: number): Promise<void> {
    return this.enqueue(async () => {
      await setBinding(tabId, undefined);
      await dropTabActivity(tabId);
    });
  }

  private async execute(cmd: Command): Promise<unknown> {
    switch (cmd.type) {
      case 'reconcile':
        return reconcile(cmd.windowId, { recover: cmd.recover });

      case 'switchSpace':
        return spaces.switchSpace(cmd);
      case 'shiftSpace':
        return spaces.shiftSpace(cmd);
      case 'createSpace':
        return spaces.createSpace(cmd);
      case 'updateSpace':
        return spaces.updateSpace(cmd);
      case 'deleteSpace':
        return spaces.deleteSpace(cmd);
      case 'moveSpace':
        return spaces.moveSpace(cmd);
      case 'openFavorite':
        return favorites.openFavorite(cmd);
      case 'addFavorite':
        return favorites.addFavorite(cmd);
      case 'addUrlFavorite':
        return favorites.addUrlFavorite(cmd);
      case 'favoritePin':
        return favorites.favoritePin(cmd);
      case 'openFavoriteByUrl':
        return favorites.openFavoriteByUrl(cmd);
      case 'unloadFavorite':
        return favorites.unloadFavorite(cmd);
      case 'resetFavorite':
        return favorites.resetFavorite(cmd);
      case 'replaceFavoriteUrl':
        return favorites.replaceFavoriteUrl(cmd);
      case 'removeFavorite':
        return favorites.removeFavorite(cmd);
      case 'moveFavorite':
        return favorites.moveFavorite(cmd);
      case 'openPin':
        return pins.openPin(cmd);
      case 'unloadPin':
        return pins.unloadPin(cmd);
      case 'resetPin':
        return pins.resetPin(cmd);
      case 'replacePinUrl':
        return pins.replacePinUrl(cmd);
      case 'pinTab':
        return pins.pinTab(cmd);
      case 'unpin':
        return pins.unpin(cmd);
      case 'togglePin':
        return pins.togglePin(cmd);
      case 'createFolder':
        return pins.createFolder(cmd);
      case 'openFolderPins':
        return pins.openFolderPins(cmd);
      case 'renameBookmark':
        return pins.renameBookmark(cmd);
      case 'deleteBookmark':
        return pins.deleteBookmark(cmd);
      case 'moveNode':
        return pins.moveNode(cmd);
      case 'openTab':
        return tabs.openTab(cmd);
      case 'activateTab':
        return tabs.activateTab(cmd);
      case 'reloadTab':
        return tabs.reloadTab(cmd);
      case 'duplicateTab':
        return tabs.duplicateTab(cmd);
      case 'closeTab':
        return tabs.closeTab(cmd);
      case 'closeOtherSpaceTabs':
        return tabs.closeOtherSpaceTabs(cmd);
      case 'moveTab':
        return tabs.moveTab(cmd);
      case 'clearSpaceTabs':
        return tabs.clearSpaceTabs(cmd);
      case 'toggleMuteTab':
        return tabs.toggleMuteTab(cmd);
      case 'restoreArchived':
        return archive.restoreArchived(cmd);
      case 'removeArchived':
        return archive.removeArchived(cmd);
      case 'clearArchive':
        return archive.clearArchive();
      case 'closeNativeSidePanel':
        return;

      case 'runAutoArchive':
        return archive.runAutoArchive();
      case 'importArc':
        return imports.importArc(cmd);
    }
    cmd satisfies never;
  }
}
