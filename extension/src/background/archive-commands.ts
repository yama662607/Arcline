import { openTabInSpace } from './tab-operations';
import { mergeArchive, selectTabsToArchive } from '../core/archive';
import { debugWarn } from '../shared/debug-log';
import type { ArchivedTab, CommandOf } from '../core/types';
import { findSpace, loadContext, spaceOfTab } from './context';
import { retry } from './queue';
import { dropTabActivity, storage } from '../shared/storage';

export async function restoreArchived(cmd: CommandOf<'restoreArchived'>) {
  const archived = await storage.getArchivedTabs();
  const entry = archived.find((a) => a.id === cmd.archiveId);
  if (!entry) return;
  const ctx = await loadContext(cmd.windowId);
  await openTabInSpace(ctx, cmd.spaceId, entry.url, true);
  await storage.setArchivedTabs(archived.filter((a) => a.id !== cmd.archiveId));
  return;
}

export async function removeArchived(cmd: CommandOf<'removeArchived'>) {
  const archived = await storage.getArchivedTabs();
  await storage.setArchivedTabs(archived.filter((a) => a.id !== cmd.archiveId));
  return;
}

export async function clearArchive() {
  await storage.setArchivedTabs([]);
  return;
}

export async function runAutoArchive() {
  const settings = await storage.getSettings();
  if (settings.autoArchiveHours <= 0) return 0;
  const activity = await storage.getTabActivity();
  const nowMs = Date.now();
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const incoming: ArchivedTab[] = [];

  for (const win of windows) {
    // The archive is kept on disk, so Incognito windows are left alone: closing their tabs
    // without saving them would lose them.
    if (win.id === undefined || win.incognito) continue;
    const ctx = await loadContext(win.id);
    const stale = selectTabsToArchive({
      tabs: ctx.tabs,
      bindings: ctx.bindings,
      activity,
      nowMs,
      thresholdHours: settings.autoArchiveHours,
    });
    if (stale.length === 0) continue;
    const ids = stale.map((t) => t.id);
    for (const t of stale) {
      const spId = spaceOfTab(ctx, t);
      const spName = (spId && findSpace(ctx, spId)?.title) || 'Space';
      incoming.push({
        id: `${t.id}-${nowMs}`,
        url: t.url,
        title: t.title || t.url,
        spaceName: spName,
        archivedAt: nowMs,
      });
    }
    await retry(() => chrome.tabs.remove(ids)).catch(debugWarn('engine: tabs.remove'));
    for (const id of ids) await dropTabActivity(id);
  }

  if (incoming.length > 0) {
    const existing = await storage.getArchivedTabs();
    await storage.setArchivedTabs(mergeArchive(existing, incoming));
  }
  return incoming.length;
}
