import { describe, expect, it } from 'vitest';
import { routeNewTabCommandBar } from '../new-tab-routing';

describe('routeNewTabCommandBar', () => {
  it('pops over the page the user was on when it can host the overlay', () => {
    expect(
      routeNewTabCommandBar({
        createdTabId: 9,
        previousActiveTabId: 3,
        lastOverlayTab: { tabId: 3, canPopup: true },
      }),
    ).toEqual({ kind: 'popup', tabId: 3 });
  });

  it('opens in place on brave:// pages instead of jumping to the last web tab', () => {
    // Active tab 5 is brave://settings; tab 3 is the last web page seen in the window
    expect(
      routeNewTabCommandBar({
        createdTabId: 9,
        previousActiveTabId: 5,
        lastOverlayTab: { tabId: 3, canPopup: true },
      }),
    ).toEqual({ kind: 'inPlace', returnTabId: 5 });
  });

  it('opens in place when no overlay-capable tab has been seen yet', () => {
    expect(
      routeNewTabCommandBar({ createdTabId: 9, previousActiveTabId: 5, lastOverlayTab: undefined }),
    ).toEqual({ kind: 'inPlace', returnTabId: 5 });
  });

  it('falls back to the cached overlay tab when the previous active tab is unknown', () => {
    expect(
      routeNewTabCommandBar({
        createdTabId: 9,
        previousActiveTabId: undefined,
        lastOverlayTab: { tabId: 3, canPopup: true },
      }),
    ).toEqual({ kind: 'popup', tabId: 3 });
  });

  it('ignores the new tab itself and asks for the slow path when nothing is known', () => {
    expect(
      routeNewTabCommandBar({
        createdTabId: 9,
        previousActiveTabId: 9,
        lastOverlayTab: { tabId: 9, canPopup: true },
      }),
    ).toEqual({ kind: 'unknown' });
  });
});
