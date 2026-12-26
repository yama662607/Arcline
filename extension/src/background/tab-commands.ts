import {
  buildEmptySpaceUrl,
  focusTab,
  isEmptySpacePageUrl,
  keepActiveInSpace,
  leaveFavorites,
  openTabInSpace,
  placeTab,
} from './tab-operations';
import { debugWarn } from '../shared/debug-log';
import { isOverlayCapableUrl } from '../core/overlay-continuity';
import { tabUrl } from '../core/snapshot';
import type { CommandOf } from '../core/types';
import { activeSpaceOf, loadContext, spaceOfTab, temporaryTabs } from './context';
import { collapseOtherSpaces } from './groups';
import { retry } from './queue';
import { dropTabActivity, setActiveSpace, setBinding, storage } from '../shared/storage';

export async function openTab(cmd: CommandOf<'openTab'>) {
  const ctx = await loadContext(cmd.windowId);
  if (!cmd.url) {
    const settings = await storage.getSettings();
    const activeTab = ctx.tabs.find((t) => t.active);
    const activeUrl = activeTab ? tabUrl(activeTab) : undefined;
    const canShowModal =
      settings.commandBarOpenMode === 'popup' &&
      activeTab?.id !== undefined &&
      typeof chrome.tabs.sendMessage === 'function' &&
      (isOverlayCapableUrl(activeUrl) || isEmptySpacePageUrl(activeUrl));
    if (canShowModal && activeTab?.id !== undefined) {
      try {
        await chrome.tabs.sendMessage(activeTab.id, { arclineCommandBar: 'open' });
        if (cmd.spaceId !== activeSpaceOf(ctx)) {
          await setActiveSpace(ctx.windowId, cmd.spaceId);
          await collapseOtherSpaces(ctx, cmd.spaceId);
        }
        return activeTab.id;
      } catch {
        // Content script not ready (e.g. tab loaded before extension install); fall back below
      }
    }
    const fallbackUrl = buildEmptySpaceUrl(cmd.spaceId, false, true) ?? undefined;
    const tab = await openTabInSpace(ctx, cmd.spaceId, fallbackUrl, true);
    if (cmd.spaceId !== activeSpaceOf(ctx)) {
      await setActiveSpace(ctx.windowId, cmd.spaceId);
      await collapseOtherSpaces(ctx, cmd.spaceId);
    }
    return tab.id;
  }
  const tab = await openTabInSpace(ctx, cmd.spaceId, cmd.url, true);
  if (cmd.spaceId !== activeSpaceOf(ctx)) {
    await setActiveSpace(ctx.windowId, cmd.spaceId);
    await collapseOtherSpaces(ctx, cmd.spaceId);
  }
  return tab.id;
}

export async function activateTab(cmd: CommandOf<'activateTab'>) {
  await focusTab(cmd.tabId);
  return;
}

export async function reloadTab(cmd: CommandOf<'reloadTab'>) {
  await retry(() => chrome.tabs.reload(cmd.tabId));
  return;
}

export async function duplicateTab(cmd: CommandOf<'duplicateTab'>) {
  const ctx = await loadContext(cmd.windowId);
  const orig = ctx.tabs.find((t) => t.id === cmd.tabId);
  const url = orig && tabUrl(orig);
  if (!orig || !url) return;
  const spaceId = spaceOfTab(ctx, orig) || activeSpaceOf(ctx);
  const created = await openTabInSpace(ctx, spaceId, url, true);
  return created.id;
}

export async function closeTab(cmd: CommandOf<'closeTab'>) {
  const ctx = await loadContext(cmd.windowId);
  await keepActiveInSpace(ctx, [cmd.tabId]);
  await retry(() => chrome.tabs.remove(cmd.tabId)).catch(debugWarn('engine: tabs.remove'));
  await setBinding(cmd.tabId, undefined);
  await dropTabActivity(cmd.tabId);
  return;
}

export async function closeOtherSpaceTabs(cmd: CommandOf<'closeOtherSpaceTabs'>) {
  const ctx = await loadContext(cmd.windowId);
  const ids = temporaryTabs(ctx, cmd.spaceId)
    .map((t) => t.id)
    .filter((id): id is number => id !== undefined && id !== cmd.keepTabId);
  if (ids.length === 0) return 0;
  await keepActiveInSpace(ctx, ids);
  await retry(() => chrome.tabs.remove(ids)).catch(debugWarn('engine: tabs.remove'));
  return ids.length;
}

export async function moveTab(cmd: CommandOf<'moveTab'>) {
  const ctx = await loadContext(cmd.windowId);
  const tab = ctx.tabs.find((t) => t.id === cmd.tabId);
  if (!tab) return;
  await leaveFavorites(ctx, tab);
  await placeTab(ctx, cmd.tabId, cmd.spaceId, cmd.index);
  return;
}

export async function clearSpaceTabs(cmd: CommandOf<'clearSpaceTabs'>) {
  const ctx = await loadContext(cmd.windowId);
  const ids = temporaryTabs(ctx, cmd.spaceId)
    .map((t) => t.id)
    .filter((id): id is number => id !== undefined);
  if (ids.length === 0) return;
  await keepActiveInSpace(ctx, ids);
  await retry(() => chrome.tabs.remove(ids)).catch(debugWarn('engine: tabs.remove'));
  return;
}

export async function toggleMuteTab(cmd: CommandOf<'toggleMuteTab'>) {
  const tab = await chrome.tabs.get(cmd.tabId).catch(debugWarn('engine: tabs.get'));
  if (!tab) return;
  await retry(() => chrome.tabs.update(cmd.tabId, { muted: !tab.mutedInfo?.muted }));
  return;
}
