/**
 * Where Cmd+T's Command Bar should appear in popup mode, decided from what the background already
 * knows synchronously (no IPC), so the decision itself adds no flicker.
 *
 * - `popup`: the user was on the last page that can host the overlay → open the modal over it.
 * - `inPlace`: the user was on a page that can't (brave://, chrome://, Web Store, other
 *   extensions) → open a Command Bar tab right there, returning to that tab on Esc, instead of
 *   jumping to some other tab just to show a popup.
 * - `unknown`: nothing cached (e.g. the Service Worker just woke up) → resolve the slow way.
 */
export type NewTabRoute =
  | { kind: 'popup'; tabId: number }
  | { kind: 'inPlace'; returnTabId: number }
  | { kind: 'unknown' };

export function routeNewTabCommandBar(opts: {
  createdTabId: number;
  /** Tab that was active right before Cmd+T, if known. */
  previousActiveTabId: number | undefined;
  /** Last tab seen in this window whose page can host the overlay, if known. */
  lastOverlayTab: { tabId: number; canPopup: boolean } | undefined;
}): NewTabRoute {
  const { createdTabId, previousActiveTabId, lastOverlayTab } = opts;
  const before = previousActiveTabId !== createdTabId ? previousActiveTabId : undefined;
  const overlay =
    lastOverlayTab && lastOverlayTab.tabId !== createdTabId && lastOverlayTab.canPopup
      ? lastOverlayTab.tabId
      : undefined;

  if (before !== undefined && before !== overlay) return { kind: 'inPlace', returnTabId: before };
  if (overlay !== undefined) return { kind: 'popup', tabId: overlay };
  return { kind: 'unknown' };
}
