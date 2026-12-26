import { describe, expect, it } from 'vitest';
import { IS_MAC } from '../platform';
import { completeSettings, DEFAULT_SETTINGS } from '../settings';
import { defaultSwitcherKeys } from '../tab-switcher';

describe('completeSettings', () => {
  it('fills defaults for missing or invalid fields', () => {
    expect(completeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(
      completeSettings({
        theme: 'invalid' as never,
        showTopBar: true,
        autoArchiveHours: 999 as never,
        showOpenInCollapsedFolders: false,
        edgeTriggerWidthPx: 999,
        edgeOpenDelayMs: -10,
        edgeCloseDelayMs: 9999,
        overlayWidthPx: 100,
        swipeToSwitchSpace: false,
        openEmptySpacePage: false,
        language: 'fr' as never,
        searchEngine: 'bing' as never,
      }),
    ).toEqual({
      theme: 'system',
      showTopBar: true,
      autoArchiveHours: 24,
      showOpenInCollapsedFolders: false,
      edgeHoverEnabled: true,
      edgeTriggerWidthPx: 24,
      edgeOpenDelayMs: 0,
      edgeCloseDelayMs: 1200,
      overlayWidthPx: 220,
      sidebarDocked: false,
      swipeToSwitchSpace: false,
      openEmptySpacePage: false,
      language: 'auto',
      searchEngine: 'google',
      commandBarOpenMode: 'popup',
      customSiteSearches: [],
      disabledSiteSearchIds: [],
      favoriteShortcuts: {},
      customShortcuts: {},
      switcherKeys: null,
      switcherPreviews: true,
    });
  });

  it('keeps the Tab Switcher keys the user set, cleaned, and null for the defaults', () => {
    const keys = { right: ['KeyL'], left: ['KeyH', 'Enter'], down: ['KeyJ'], up: ['KeyK'] };
    expect(completeSettings({ switcherKeys: keys as never }).switcherKeys).toEqual({
      // Not saved: this platform's defaults (tests run as a Mac or not, like the build machine).
      next: defaultSwitcherKeys(IS_MAC).next,
      prev: defaultSwitcherKeys(IS_MAC).prev,
      right: ['KeyL'],
      left: ['KeyH'],
      down: ['KeyJ'],
      up: ['KeyK'],
    });
    expect(completeSettings({ switcherKeys: 'nonsense' as never }).switcherKeys).toBeNull();
  });

  it('docks the sidebar only when the user turned it on', () => {
    expect(completeSettings({ sidebarDocked: true }).sidebarDocked).toBe(true);
    expect(completeSettings({ sidebarDocked: 'yes' as never }).sidebarDocked).toBe(false);
  });

  it('drops the removed in-page Ctrl+Tab setting from older saves', () => {
    expect(completeSettings({ ctrlTabSwitcher: true } as never)).not.toHaveProperty(
      'ctrlTabSwitcher',
    );
  });

  it('keeps valid language, search engine, command bar mode, and custom shortcuts', () => {
    expect(
      completeSettings({
        language: 'ja',
        searchEngine: 'brave',
        commandBarOpenMode: 'newtab',
        disabledSiteSearchIds: ['reddit', 'custom:docs'],
        customShortcuts: { openCommandBar: 'Alt+Space', toggleSidebar: 'Ctrl+B' },
      }),
    ).toMatchObject({
      language: 'ja',
      searchEngine: 'brave',
      commandBarOpenMode: 'newtab',
      disabledSiteSearchIds: ['reddit', 'custom:docs'],
      customShortcuts: { openCommandBar: 'alt+space', toggleSidebar: 'ctrl+b' },
    });
  });
});

describe('Tab Switcher page pictures', () => {
  it('are on unless the user turned them off', () => {
    expect(completeSettings(undefined).switcherPreviews).toBe(true);
    expect(completeSettings({ switcherPreviews: false }).switcherPreviews).toBe(false);
    expect(completeSettings({ switcherPreviews: 'no' as never }).switcherPreviews).toBe(true);
  });
});
