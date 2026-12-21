import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { expect, test, VISUAL_DIR } from './fixtures';

// The hotkey Tab Switcher across Spaces. Browser commands cannot be pressed from Playwright, so
// the switcher opens through the page-level Ctrl+Tab fallback (`ctrlTabSwitcher`); everything
// after that (keys, rows, release) is the same path a real hotkey takes. Real OS keys are covered
// by scripts/real-keys/run.mjs.

const EMACS = {
  right: ['KeyQ', 'KeyF', 'ArrowRight', 'Tab'],
  left: ['KeyE', 'Shift+KeyQ', 'KeyB', 'ArrowLeft', 'Shift+Tab'],
  down: ['KeyN', 'ArrowDown'],
  up: ['KeyP', 'ArrowUp'],
};

test.describe('Tab Switcher across Spaces', () => {
  test('moves between Space rows with the bound keys and switches Space on release', async ({
    arcline,
  }) => {
    await arcline.setSettings({ ctrlTabSwitcher: true, switcherKeys: EMACS });
    const panel = await arcline.openPanel();
    const cmd = (c: Record<string, unknown>) =>
      panel.evaluate((c) => chrome.runtime.sendMessage({ arclineCommand: c }), c);
    const windowId = arcline.windowId;
    await cmd({ type: 'createSpace', windowId, name: 'Work' });
    await cmd({ type: 'createSpace', windowId, name: 'Play' });
    const spaceIds = await arcline.worker.evaluate(async (rootId) => {
      const nodes = await chrome.bookmarks.getChildren(rootId);
      return Object.fromEntries(nodes.filter((n) => !n.url).map((n) => [n.title, n.id]));
    }, arcline.rootId);
    expect(spaceIds.Work).toBeTruthy();
    expect(spaceIds.Play).toBeTruthy();

    const open = async (spaceId: string, name: string): Promise<Page> => {
      const url = `${arcline.serverUrl}/page/${name}`;
      await cmd({ type: 'openTab', windowId, spaceId, url });
      await expect
        .poll(() => arcline.context.pages().some((p) => p.url() === url), { timeout: 5_000 })
        .toBe(true);
      const page = arcline.context.pages().find((p) => p.url() === url) as Page;
      await page.bringToFront();
      await page.waitForLoadState('domcontentloaded');
      return page;
    };
    const tabIdOf = (name: string) =>
      arcline.worker.evaluate(async (n) => {
        const tabs = await chrome.tabs.query({});
        return tabs.find((t) => t.url?.endsWith(`/page/${n}`))?.id ?? -1;
      }, name);

    await open(spaceIds.Work, 'work-one');
    await open(spaceIds.Work, 'work-two');
    const play = await open(spaceIds.Play, 'play-one');
    await expect
      .poll(() =>
        arcline.worker.evaluate(
          async ([w, want]) => {
            const res = await chrome.storage.session.get('arcline:activeSpaces');
            return (res['arcline:activeSpaces'] as Record<number, string> | undefined)?.[w] === want;
          },
          [windowId, spaceIds.Play] as const,
        ),
      )
      .toBe(true);

    await play.keyboard.down('Control');
    await play.keyboard.press('Tab');
    const switcherFrame = () => play.frames().find((f) => f.url().includes('/tab-switcher.html'));
    await expect.poll(() => Boolean(switcherFrame()), { timeout: 5_000 }).toBe(true);
    const switcher = switcherFrame();
    if (!switcher) throw new Error('switcher frame missing');
    await expect(switcher.locator('.row.recent [role="option"]').first()).toBeVisible();

    // One row per Space with open tabs, each labeled, after the recent row.
    const labels = await switcher
      .locator('.row')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    const workRow = labels.indexOf('Work');
    expect(labels).toContain('Play');
    expect(workRow).toBeGreaterThan(0);
    const activeRow = () => switcher.locator('.row.active').getAttribute('aria-label');
    const selectedTab = async () =>
      Number(await switcher.locator('[aria-selected="true"]').getAttribute('data-tab-id'));

    // ⌃N moves down a row at a time, ⌃P back up.
    for (let i = 0; i < workRow; i++) await play.keyboard.press('n');
    await expect.poll(activeRow).toBe('Work');
    await play.keyboard.press('n');
    await play.keyboard.press('p');
    await expect.poll(activeRow).toBe('Work');
    // Entering a row selects its most recent tab; ⌃F moves right (older), ⌃B back.
    await expect.poll(selectedTab).toBe(await tabIdOf('work-two'));
    await play.keyboard.press('f');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    await play.screenshot({ path: join(VISUAL_DIR, 'tab-switcher-rows.png') });
    await play.keyboard.press('b');
    await play.keyboard.press('f');
    // A key the user did not bind (⌃A) neither moves the selection nor reaches the page.
    await play.evaluate(() => {
      (window as { sawKey?: string[] }).sawKey = [];
      window.addEventListener('keydown', (e) => (window as { sawKey?: string[] }).sawKey?.push(e.code));
    });
    await play.keyboard.press('a');
    await play.waitForTimeout(150);
    expect(await play.evaluate(() => (window as { sawKey?: string[] }).sawKey)).toEqual([]);
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));

    await play.keyboard.up('Control');
    await expect.poll(() => Boolean(switcherFrame())).toBe(false);
    const workOne = await tabIdOf('work-one');
    await expect
      .poll(() =>
        arcline.worker.evaluate(async () => {
          const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          return t?.id;
        }),
      )
      .toBe(workOne);
    // Switching to a tab in another Space switches the sidebar's Space too.
    await expect
      .poll(() =>
        arcline.worker.evaluate(
          async ([w]) => {
            const res = await chrome.storage.session.get('arcline:activeSpaces');
            return (res['arcline:activeSpaces'] as Record<number, string> | undefined)?.[w];
          },
          [windowId] as const,
        ),
      )
      .toBe(spaceIds.Work);
  });
});

test('a fresh install gets Control+Q for the Tab Switcher and no key for pinning', async ({
  arcline,
}) => {
  const commands = await arcline.worker.evaluate(async () =>
    Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name, c.shortcut ?? ''])),
  );
  // Four suggested keys at most per extension: the switcher took the pin command's.
  expect(commands['open-tab-switcher']).toMatch(/^(⌃Q|Ctrl\+Q)$/);
  expect(commands['toggle-pin']).toBe('');
});
