import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { expect, test, VISUAL_DIR } from './fixtures';

// The hotkey Tab Switcher across Spaces. Browser commands cannot be pressed from Playwright, so
// the test holds Control in the page and calls the hotkey's handler in the Service Worker;
// everything after that (keys, rows, release) is the path a real hotkey takes. Real OS keys are
// covered by scripts/real-keys/run.mjs.

const EMACS = {
  right: ['KeyQ', 'KeyF', 'ArrowRight', 'Tab'],
  left: ['KeyA', 'Shift+KeyQ', 'KeyB', 'ArrowLeft', 'Shift+Tab'],
  down: ['KeyN', 'ArrowDown'],
  up: ['KeyP', 'ArrowUp'],
};

test.describe('Tab Switcher across Spaces', () => {
  test('moves between Space rows with the bound keys and switches Space on release', async ({
    arcline,
  }) => {
    await arcline.setSettings({ switcherKeys: EMACS });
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
    await arcline.pressSwitcherHotkey();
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
    // Up and down go straight from the selected card: it started on the recent row's second card,
    // so Work's second card (work-one), whatever shorter rows were passed. ⌃A/⌃B back, ⌃F on.
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    await play.screenshot({ path: join(VISUAL_DIR, 'tab-switcher-rows.png') });
    await play.keyboard.press('a');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-two'));
    await play.keyboard.press('f');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    // A key the user did not bind (⌃K) neither moves the selection nor reaches the page.
    await play.evaluate(() => {
      (window as { sawKey?: string[] }).sawKey = [];
      window.addEventListener('keydown', (e) => (window as { sawKey?: string[] }).sawKey?.push(e.code));
    });
    await play.keyboard.press('k');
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

test.describe('Start Guide: Tab Switcher step', () => {
  const toSwitcherStep = async (onb: Page) => {
    await expect(onb.getByTestId('onboarding-step-welcome')).toBeVisible();
    await onb.getByTestId('onboarding-language-toggle').locator('[data-value="en"]').click();
    await onb.getByTestId('onboarding-choice-fresh').click();
    while (!(await onb.getByTestId('onboarding-step-switcher').isVisible())) {
      await onb.getByTestId('onboarding-next').click();
    }
  };

  test('is checked off by really opening the switcher, leaving, and tapping back', async ({
    arcline,
  }) => {
    const other = await arcline.context.newPage();
    await other.goto(`${arcline.serverUrl}/page/alpha`);
    const onb = await arcline.context.newPage();
    const errors: string[] = [];
    onb.on('pageerror', (e) => errors.push(e.message));
    await onb.goto(`chrome-extension://${arcline.extensionId}/onboarding.html`);
    await toSwitcherStep(onb);
    const activeUrl = () =>
      arcline.worker.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return t?.url ?? '';
      });

    // The title shows the key that is really bound, not a hard-coded one.
    await expect(onb.getByRole('heading', { level: 1 })).toHaveText(/^(⌃Q|Ctrl\+Q) switches tabs$/);
    const rows = onb.getByTestId('onboarding-switcher-practice').locator('li');
    await expect(rows.nth(0)).not.toHaveAttribute('data-done');
    // There is another tab to go to, so no practice tab is offered.
    await expect(onb.getByTestId('onboarding-switcher-practice-tab')).toHaveCount(0);

    // 1. Hold the hotkey on this page: the in-page list opens here and the first row is done.
    await onb.bringToFront();
    await onb.keyboard.down('Control');
    await arcline.pressSwitcherHotkey();
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
    // 2. Let go: the previous tab comes forward. Then a quick tap there brings this page back.
    await onb.keyboard.up('Control');
    await expect.poll(activeUrl).toContain('/page/alpha');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
    await other.bringToFront();
    await other.keyboard.down('Control');
    await arcline.pressSwitcherHotkey();
    await other.keyboard.up('Control');
    await expect.poll(activeUrl).toContain('/onboarding.html');
    await onb.bringToFront();
    await expect(rows.nth(1)).toHaveAttribute('data-done', 'true');
    await expect(onb.getByTestId('onboarding-switcher-tried')).toBeVisible();
    await onb.screenshot({ path: join(VISUAL_DIR, 'onboarding-switcher-step.png') });
    expect(errors).toEqual([]);
  });

  test('offers a practice tab when there is nowhere to switch, and leads to the shortcut when unbound', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    await onb.goto(`chrome-extension://${arcline.extensionId}/onboarding.html`);
    for (const p of arcline.context.pages()) if (p !== onb) await p.close();
    await toSwitcherStep(onb);
    await expect(onb.getByTestId('onboarding-switcher-practice-tab')).toBeVisible();
    await onb.getByTestId('onboarding-switcher-practice-tab').click();
    await expect(onb.getByTestId('onboarding-switcher-practice-tab')).toHaveCount(0);
    // The practice tab opened behind, so this page keeps the user.
    expect(
      await arcline.worker.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return t?.url ?? '';
      }),
    ).toContain('/onboarding.html');

    // Take the key away, as when another extension owns it: the step asks to assign one.
    const shortcuts = await arcline.context.newPage();
    await shortcuts.goto('chrome://extensions/shortcuts');
    await shortcuts.evaluate(
      (id) =>
        (
          chrome as unknown as {
            developerPrivate: {
              updateExtensionCommand: (u: object) => Promise<void>;
            };
          }
        ).developerPrivate.updateExtensionCommand({
          extensionId: id,
          commandName: 'open-tab-switcher',
          keybinding: '',
        }),
      arcline.extensionId,
    );
    await shortcuts.close();
    await onb.bringToFront();
    await onb.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(onb.getByTestId('onboarding-switcher-unbound')).toBeVisible();
    await expect(onb.getByRole('heading', { level: 1 })).toHaveText('Switch tabs from the keyboard');
    await expect(onb.getByTestId('onboarding-switcher-practice')).toHaveCount(0);
  });
});
