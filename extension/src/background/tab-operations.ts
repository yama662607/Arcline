import { debugWarn } from '../shared/debug-log';
import { isSafeNavigableUrl } from '../core/snapshot';
import type { TabInfo } from '../core/types';
import { activeSpaceOf, reloadTabs, spaceTabs, temporaryTabs, type WindowContext } from './context';
import { groupTabs } from './groups';
import { retry } from './queue';
import { setBinding } from '../shared/storage';

export async function focusTab(tabId: number): Promise<void> {
  await retry(() => chrome.tabs.update(tabId, { active: true }));
}

export async function openTabInSpace(
  ctx: WindowContext,
  spaceId: string,
  url?: string,
  active = true,
): Promise<chrome.tabs.Tab> {
  const safeUrl = url && isSafeNavigableUrl(url) ? url.trim() : undefined;
  const resolvedUrl = safeUrl ?? buildEmptySpaceUrl(spaceId, false) ?? undefined;
  const tab = await chrome.tabs.create({ windowId: ctx.windowId, url: resolvedUrl, active });
  ctx.tabs.push(tab as TabInfo);
  if (tab.id !== undefined) {
    await groupTabs(ctx, spaceId, [tab.id]);
  }
  return tab;
}

export async function keepActiveInSpace(ctx: WindowContext, closingIds: number[]): Promise<void> {
  const active = ctx.tabs.find((t) => t.active);
  if (active?.id === undefined || !closingIds.includes(active.id)) return;
  const spaceId = activeSpaceOf(ctx);
  const remaining = spaceTabs(ctx, spaceId).filter(
    (t): t is TabInfo & { id: number } => t.id !== undefined && !closingIds.includes(t.id),
  );
  const next = remaining.at(-1);
  if (next) {
    await focusTab(next.id);
    return;
  }
  const fav = ctx.tabs.find(
    (t): t is TabInfo & { id: number } =>
      t.id !== undefined && Boolean(t.pinned) && !closingIds.includes(t.id),
  );
  if (fav) {
    await focusTab(fav.id);
    return;
  }
  await openTabInSpace(ctx, spaceId);
}

export async function leaveFavorites(ctx: WindowContext, tab: TabInfo): Promise<void> {
  const tabId = tab.id;
  if (tabId === undefined) return;
  const binding = ctx.bindings[tabId];
  if (binding?.kind === 'favorite') {
    ctx.bindings = await setBinding(tabId, undefined);
    await chrome.bookmarks.remove(binding.id).catch(debugWarn('engine: bookmarks.remove'));
  }
  if (tab.pinned) {
    await retry(() => chrome.tabs.update(tabId, { pinned: false }));
  }
}

export async function placeTab(
  ctx: WindowContext,
  tabId: number,
  spaceId: string,
  index?: number,
): Promise<void> {
  await groupTabs(ctx, spaceId, [tabId]);
  await reloadTabs(ctx);
  const moving = ctx.tabs.find((t) => t.id === tabId);
  if (!moving || moving.index === undefined || index === undefined) return;
  const others = temporaryTabs(ctx, spaceId).filter((t) => t.id !== tabId);
  const anchor = others[index];
  const last = others.at(-1);
  let target: number | undefined;
  if (anchor?.index !== undefined) {
    target = moving.index < anchor.index ? anchor.index - 1 : anchor.index;
  } else if (last?.index !== undefined && moving.index <= last.index) {
    target = last.index;
  }
  if (target !== undefined && target !== moving.index) {
    await retry(() => chrome.tabs.move(tabId, { index: target }));
  }
}

export function isEmptySpacePageUrl(url?: string): boolean {
  if (!url) return false;
  return url.includes('/empty-space.html');
}

export function buildEmptySpaceUrl(
  spaceId: string,
  openOverlay: boolean,
  commandBar = false,
): string | null {
  const getUrl = chrome.runtime?.getURL;
  if (typeof getUrl !== 'function') return null;
  const base = getUrl('empty-space.html');
  const params = new URLSearchParams({ spaceId });
  if (openOverlay) params.set('openOverlay', '1');
  if (commandBar) params.set('commandBar', '1');
  return `${base}?${params.toString()}`;
}
