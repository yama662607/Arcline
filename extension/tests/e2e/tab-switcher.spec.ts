import type { Frame, Page } from '@playwright/test';
import { join } from 'node:path';
import { type ArclineFixture, expect, test, VISUAL_DIR } from './fixtures';

// The hotkey Tab Switcher across Spaces. Browser commands cannot be pressed from Playwright, so
// the test holds Control in the page and calls the hotkey's handler in the Service Worker;
// everything after that (keys, rows, release) is the path a real hotkey takes. Real OS keys are
// covered by scripts/real-keys/run.mjs.

const EMACS = {
  next: ['KeyQ', 'Tab'],
  prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
  right: ['KeyF', 'ArrowRight'],
  left: ['KeyB', 'ArrowLeft'],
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
      const idOf = (title: string) => nodes.find((n) => !n.url && n.title === title)?.id ?? '';
      return { Work: idOf('Work'), Play: idOf('Play') };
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
            return (
              (res['arcline:activeSpaces'] as Record<number, string> | undefined)?.[w] === want
            );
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
    // so Work's second card (work-one), whatever shorter rows were passed. ⌃A back, ⌃F on.
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    await play.screenshot({ path: join(VISUAL_DIR, 'tab-switcher-rows.png') });
    await play.keyboard.press('a');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-two'));
    await play.keyboard.press('f');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    // ⌃F at the end of the row goes around it; ⌃Q (the hotkey's letter) goes on into the next
    // Space's row, and ⌃A comes back to the end of this one.
    await play.keyboard.press('f');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-two'));
    await play.keyboard.press('b');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    await play.keyboard.press('q');
    await expect.poll(activeRow).toBe(labels[workRow + 1]);
    await play.keyboard.press('a');
    await expect.poll(activeRow).toBe('Work');
    await expect.poll(selectedTab).toBe(await tabIdOf('work-one'));
    // A key the user did not bind (⌃K) neither moves the selection nor reaches the page.
    await play.evaluate(() => {
      (window as { sawKey?: string[] }).sawKey = [];
      window.addEventListener('keydown', (e) =>
        (window as { sawKey?: string[] }).sawKey?.push(e.code),
      );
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

const storedPreviews = (arcline: ArclineFixture) =>
  arcline.worker.evaluate(async () =>
    Object.keys(await chrome.storage.session.get(null)).filter((k) =>
      k.startsWith('arcline:preview:'),
    ),
  );

const openPage = async (arcline: ArclineFixture, name: string) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/${name}`);
  await page.bringToFront();
  return page;
};

test('turning page pictures off deletes the ones held and takes no more', async ({ arcline }) => {
  await openPage(arcline, 'alpha');
  await expect.poll(() => storedPreviews(arcline), { timeout: 5_000 }).not.toEqual([]);

  const panel = await arcline.openPanel();
  await panel.getByRole('button', { name: /^(設定・アーカイブ|Settings, archive)/ }).click();
  await panel.getByRole('button', { name: /操作|Controls/ }).click();
  const toggle = panel.getByRole('switch', { name: /ページの画像|page pictures/i });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect.poll(() => storedPreviews(arcline)).toEqual([]);

  // A page looked at long enough to be taken, were it on.
  const beta = await openPage(arcline, 'beta');
  await beta.waitForTimeout(1_800);
  expect(await storedPreviews(arcline)).toEqual([]);

  await toggle.click();
  await openPage(arcline, 'gamma');
  await expect.poll(() => storedPreviews(arcline), { timeout: 5_000 }).not.toEqual([]);
});

// What an update from 1.0.4 leaves behind (the rule is unit tested in update-notice).
const leaveNotice = (arcline: ArclineFixture) =>
  arcline.worker.evaluate(() => chrome.storage.local.set({ 'arcline:updateNotice': true }));

test('after an update the sidebar says once that pictures are taken, and can stop it', async ({
  arcline,
}) => {
  const panel = await arcline.openPanel();
  const notice = panel.getByTestId('update-notice');
  // A new install is not told about an update.
  await expect(notice).toHaveCount(0);

  await leaveNotice(arcline);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(/⌃Q|Ctrl\+Q/);
  await expect(notice).toContainText(/⌃⇧←|Alt\+Shift\+←/);
  await notice.getByRole('button', { name: /画像をオフ|Turn pictures off/ }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => arcline.getSettings()).toMatchObject({ switcherPreviews: false });

  await panel.reload();
  await panel.locator('[data-arcline-ready="true"]').waitFor();
  await expect(notice).toHaveCount(0);
});

test('the update notice does not speak of pictures once they are off', async ({ arcline }) => {
  await arcline.setSettings({ switcherPreviews: false });
  await leaveNotice(arcline);
  const notice = (await arcline.openPanel()).getByTestId('update-notice');
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText(/画像|picture/i);
});

test('OK closes the update notice and leaves the pictures on', async ({ arcline }) => {
  await leaveNotice(arcline);
  const panel = await arcline.openPanel();
  const notice = panel.getByTestId('update-notice');
  await notice.getByRole('button', { name: 'OK' }).click();
  await expect(notice).toHaveCount(0);
  await openPage(arcline, 'alpha');
  await expect.poll(() => storedPreviews(arcline), { timeout: 5_000 }).not.toEqual([]);
});

test('a fresh install gets Control+Q for the Tab Switcher and keeps Pin/Unpin\u2019s key', async ({
  arcline,
}) => {
  const commands = await arcline.worker.evaluate(async () =>
    Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name, c.shortcut ?? ''])),
  );
  // Four suggested keys at most per extension. Pin/Unpin keeps the one 1.0.4 gave it; the Space
  // commands, also reachable from the dots, a swipe and the switcher, are left unassigned.
  expect(commands['open-tab-switcher']).toMatch(/^(⌃Q|Ctrl\+Q)$/);
  expect(commands['toggle-pin']).toMatch(/^(⌃⇧D|Alt\+Shift\+D)$/);
  expect(commands['next-space']).toBe('');
  expect(commands['previous-space']).toBe('');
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
    // The note names the bound key and says nothing about Spaces: a fresh install has only Main.
    const note = onb.getByTestId('onboarding-switcher-more');
    await expect(note).toContainText(/each Q goes to the next tab and (⌫|Backspace) closes/);
    await expect(note).not.toContainText('Space');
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
    await expect(onb.getByRole('heading', { level: 1 })).toHaveText(
      'Switch tabs from the keyboard',
    );
    await expect(onb.getByTestId('onboarding-switcher-practice')).toHaveCount(0);
  });
});

test('opens in its own window even when the browser window is off screen', async ({ arcline }) => {
  // No content script on this page, so the switcher uses its own window.
  const page = await arcline.context.newPage();
  await page.goto('chrome://version');
  await page.bringToFront();
  const cdp = await arcline.context.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 3000, top: 22 } });
  await arcline.pressSwitcherHotkey();
  await expect
    .poll(() => arcline.context.pages().some((p) => p.url().includes('/tab-switcher.html')), {
      timeout: 5_000,
    })
    .toBe(true);
});

// What the person sees at one spot of the window: is it the page's red, or Arcline's own drawing?
const isRedAt = async (page: Page, xPart: number, yPart: number) => {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ([data, x, y]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return true;
      ctx.drawImage(img, 0, 0);
      const [r = 0, g = 0, b = 0] = ctx.getImageData(img.width * x, img.height * y, 1, 1).data;
      return r > 200 && g < 60 && b < 60;
    },
    [shot, xPart, yPart] as const,
  );
};

// Two pages, the switcher held open over the second one, which `prepare` has dressed up first.
const openOver = async (
  arcline: ArclineFixture,
  prepare: (page: Page) => Promise<unknown>,
  modifier: 'Alt' | 'Control' = 'Control',
) => {
  const open = async (name: string) => {
    const p = await arcline.context.newPage();
    await p.goto(`${arcline.serverUrl}/page/${name}`);
    await p.bringToFront();
    return p;
  };
  await open('under');
  const page = await open('over');
  await prepare(page);
  await page.keyboard.down(modifier);
  await arcline.pressSwitcherHotkey();
  const frame = () => page.frames().find((f) => f.url().includes('/tab-switcher.html')) as Frame;
  await expect.poll(() => Boolean(frame()), { timeout: 5_000 }).toBe(true);
  const switcher = frame() as Frame;
  await expect(switcher.locator('.row.recent [role="option"]').first()).toBeVisible();
  const underCard = switcher.locator('.row.recent [role="option"]').filter({ hasText: 'UNDER' });
  return { page, switcher, underCard };
};

const activeTabUrl = (arcline: ArclineFixture) =>
  arcline.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab?.url ?? '';
  });

// A dialog over the whole page, in the browser's top layer (as video players and sites do),
// with one button filling it: what a stray click would press.
const addModal = (page: Page) =>
  page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.style.cssText =
      'width:100vw;height:100vh;max-width:none;max-height:none;border:0;padding:0;margin:0';
    const button = document.createElement('button');
    button.style.cssText = 'width:100%;height:100%;border:0;background:rgb(255,0,0)';
    button.textContent = 'Delete';
    button.addEventListener('click', () => {
      document.title = 'PRESSED';
    });
    dialog.append(button);
    document.body.append(dialog);
    dialog.showModal();
  });

test('Escape restores a lost page selection without taking focus from another field', async ({
  arcline,
}) => {
  const { page } = await openOver(arcline, (p) =>
    p.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'probe';
      input.value = 'sample';
      const other = document.createElement('input');
      other.id = 'other';
      document.body.append(input, other);
      input.focus();
      input.setSelectionRange(1, 4);
    }),
  );
  const probe = page.locator('#probe');
  const cancel = async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.up('Control');
    await expect(page.locator('[data-arcline-tab-switcher]')).toHaveCount(0);
    expect(await activeTabUrl(arcline)).toBe(page.url());
  };
  await probe.blur();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await cancel();
  await expect(probe).toBeFocused({ timeout: 1500 });
  expect(
    await probe.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
  ).toEqual([1, 4]);
  await page.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  await expect(page.locator('[data-arcline-tab-switcher]')).toHaveCount(1);
  const other = page.locator('#other');
  await other.focus();
  await cancel();
  await expect(other).toBeFocused();
});

test('shows above a page\u2019s modal dialog, not behind it', async ({ arcline }) => {
  const { page } = await openOver(arcline, addModal);
  // The middle of the window shows the switcher, not the dialog.
  await expect.poll(() => isRedAt(page, 0.5, 0.5), { timeout: 5_000 }).toBe(false);
  await page.keyboard.up('Control');
});

test('a click on a card over a modal dialog switches, and presses nothing under it', async ({
  arcline,
}) => {
  // Alt, so this is a plain click (Control+click is a right click on a Mac: the next test).
  const { page, underCard } = await openOver(arcline, addModal, 'Alt');
  await underCard.click({ timeout: 5_000 });
  await expect.poll(() => activeTabUrl(arcline)).toContain('/page/under');
  expect(await page.title()).not.toBe('PRESSED');
});

test('the switcher stays clickable over the active modal when two dialogs are open', async ({
  arcline,
}) => {
  const { page, underCard } = await openOver(
    arcline,
    async (page) => {
      await addModal(page);
      await addModal(page);
    },
    'Alt',
  );
  const center = await underCard.boundingBox();
  if (!center) throw new Error('No card to click');
  await page.mouse.click(center.x + center.width / 2, center.y + center.height / 2);
  expect(await page.title()).not.toBe('PRESSED');
  await expect.poll(() => activeTabUrl(arcline)).toContain('/page/under');
});

test('only the current session can relay a host-frame click to the rendered card', async ({
  arcline,
}) => {
  const { page, underCard } = await openOver(arcline, addModal, 'Alt');
  // Exercise the message path deterministically, even on runs where the browser
  // already routes the first physical click straight to the child document.
  const accepted = await underCard.evaluate(async (el) => {
    const box = el.getBoundingClientRect();
    const point = {
      type: 'frameClick',
      x: (box.left + box.width / 2) / innerWidth,
      y: (box.top + box.height / 2) / innerHeight,
    };
    const send = async (session: string, input: typeof point) => {
      const result = await chrome.runtime.sendMessage({ arclineSwitcherInput: { session, input } });
      return result?.ok;
    };
    const session = location.hash.slice(1);
    return [
      await send('stale', point),
      await send(session, { ...point, x: -0.25 }),
      await send(session, { ...point, y: 1 }),
      await send(session, point),
    ];
  });
  expect(accepted).toEqual([false, false, false, true]);
  await expect.poll(() => activeTabUrl(arcline)).toContain('/page/under');
  expect(await page.title()).not.toBe('PRESSED');
});

test('a card can be clicked with Control still held', async ({ arcline }) => {
  const { underCard } = await openOver(arcline, async () => undefined);
  await underCard.click({ modifiers: ['Control'], timeout: 5_000 });
  await expect.poll(() => activeTabUrl(arcline)).toContain('/page/under');
});

test('a page\u2019s own backdrop style does not paint behind the switcher', async ({ arcline }) => {
  const { page } = await openOver(arcline, (p) =>
    p.addStyleTag({ content: '::backdrop { background: rgb(255, 0, 0) }' }),
  );
  // A corner, outside the panel.
  await expect.poll(() => isRedAt(page, 0.01, 0.98), { timeout: 5_000 }).toBe(false);
  await page.keyboard.up('Control');
});

test('cards show a picture of each page seen, kept only in session memory', async ({ arcline }) => {
  const open = async (name: string) => {
    const p = await arcline.context.newPage();
    await p.goto(`${arcline.serverUrl}/page/${name}`);
    await p.bringToFront();
    return p;
  };
  const tabIdOf = (name: string) =>
    arcline.worker.evaluate(async (n) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => t.url?.includes(`/page/${n}`))?.id ?? -1;
    }, name);
  const stored = () =>
    arcline.worker.evaluate(async () => {
      const all = await chrome.storage.session.get(null);
      return Object.fromEntries(
        Object.entries(all)
          .filter(([k]) => k.startsWith('arcline:preview:'))
          .map(([k, v]) => [k.slice('arcline:preview:'.length), (v as { url: string }).url]),
      );
    });

  const alpha = await open('alpha');
  const beta = await open('beta');
  const gamma = await open('gamma');
  const ids = {
    alpha: await tabIdOf('alpha'),
    beta: await tabIdOf('beta'),
    gamma: await tabIdOf('gamma'),
  };
  // Each page is captured once it has been in front for a moment.
  for (const [name, page] of [
    ['alpha', alpha],
    ['beta', beta],
    ['gamma', gamma],
  ] as const) {
    await arcline.worker.evaluate((id) => chrome.tabs.update(id, { active: true }), ids[name]);
    await page.bringToFront();
    await expect.poll(stored, { timeout: 5_000 }).toHaveProperty(String(ids[name]));
  }
  // Nothing of it in local storage: the pictures go when the browser quits.
  expect(
    await arcline.worker.evaluate(async () =>
      Object.keys(await chrome.storage.local.get(null)).filter((k) => k.includes('preview')),
    ),
  ).toEqual([]);

  // Beta moves on to another page while in the background: its old picture is not shown.
  await arcline.worker.evaluate(([id, url]) => chrome.tabs.update(id, { url }), [
    ids.beta,
    `${arcline.serverUrl}/page/delta`,
  ] as const);
  await expect.poll(() => tabIdOf('delta')).toBe(ids.beta);

  await gamma.bringToFront();
  await gamma.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  const frame = () => gamma.frames().find((f) => f.url().includes('/tab-switcher.html')) as Frame;
  await expect.poll(() => Boolean(frame()), { timeout: 5_000 }).toBe(true);
  const switcher = frame();
  if (!switcher) throw new Error('switcher frame missing');
  const shot = (id: number) => switcher.locator(`.row.recent .card[data-tab-id="${id}"] img.shot`);
  await expect(shot(ids.alpha)).toBeVisible();
  await expect(shot(ids.gamma)).toBeVisible();
  await expect(shot(ids.beta)).toHaveCount(0);
  // The row's name sits above its cards.
  const head = await switcher.locator('.row.recent .row-head').boundingBox();
  const firstCard = await switcher.locator('.row.recent .card').first().boundingBox();
  expect(head && firstCard && head.y + head.height <= firstCard.y).toBe(true);
  // Four cards and two rows fit the page: nothing to scroll to.
  expect(
    await switcher.locator('#switcher').evaluate((el) => ({
      x: el.scrollWidth - el.clientWidth,
      y: el.scrollHeight - el.clientHeight,
    })),
  ).toEqual({ x: 0, y: 0 });
  // The screenshot is evidence of actual loaded page pictures, not a guessed delay.
  await Promise.all(
    [ids.alpha, ids.gamma].map((id) => shot(id).evaluate((img: HTMLImageElement) => img.decode())),
  );
  await gamma.screenshot({ path: join(VISUAL_DIR, 'tab-switcher-previews.png') });
  await gamma.keyboard.press('Escape');
  await gamma.keyboard.up('Control');

  // A closed tab's picture is dropped.
  await alpha.close();
  await expect.poll(stored).not.toHaveProperty(String(ids.alpha));
});

test('no picture is taken while Arcline’s sidebar covers the page', async ({ arcline }) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/alpha`);
  const id = await arcline.worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((t) => t.url?.includes('/page/alpha'))?.id ?? -1;
  });
  const hasPreview = () =>
    arcline.worker.evaluate(
      async (key) => key in (await chrome.storage.session.get(key)),
      `arcline:preview:${id}`,
    );
  await arcline.worker.evaluate(
    (tabId) => chrome.tabs.sendMessage(tabId, { arclineOverlay: 'open' }),
    id,
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const panel = document
          .getElementById('arcline-overlay-host')
          ?.shadowRoot?.querySelector('[data-arcline-panel]');
        return (panel?.getBoundingClientRect().right ?? 0) > 0;
      }),
    )
    .toBe(true);
  await arcline.worker.evaluate((tabId) => chrome.tabs.update(tabId, { active: true }), id);
  await page.bringToFront();
  await page.waitForTimeout(1500);
  expect(await hasPreview()).toBe(false);
  // Once it is out of the way, the page is taken.
  await arcline.worker.evaluate(
    (tabId) => chrome.tabs.sendMessage(tabId, { arclineOverlay: 'close' }),
    id,
  );
  await expect.poll(hasPreview, { timeout: 6_000 }).toBe(true);
});

test('the page left at the hotkey gets its picture while the switcher is open', async ({
  arcline,
}) => {
  const first = await arcline.context.newPage();
  await first.goto(`${arcline.serverUrl}/page/alpha`);
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/beta`);
  await page.bringToFront();
  const id = await arcline.worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url?.includes('/page/beta'));
    if (tab?.id !== undefined) await chrome.tabs.update(tab.id, { active: true });
    return tab?.id ?? -1;
  });
  // Before the page has settled long enough for its own picture.
  await page.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  const frame = () => page.frames().find((f) => f.url().includes('/tab-switcher.html')) as Frame;
  await expect.poll(() => Boolean(frame()), { timeout: 5_000 }).toBe(true);
  await expect(frame().locator(`.row.recent .card[data-tab-id="${id}"] img.shot`)).toBeVisible();
  // A picture stored while the list is open shows up on its card without reopening.
  const alpha = await arcline.worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    const data = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    if (tab?.id !== undefined) {
      await chrome.storage.session.set({
        [`arcline:preview:${tab.id}`]: { url: tab.url, at: 1, data },
      });
    }
    return { id: tab?.id ?? -1, data };
  }, `${arcline.serverUrl}/page/alpha`);
  await expect(
    frame().locator(`.row.recent .card[data-tab-id="${alpha.id}"] img.shot`),
  ).toHaveAttribute('src', alpha.data);
  await arcline.setSettings({ switcherPreviews: false });
  await expect.poll(() => storedPreviews(arcline)).toEqual([]);
  await expect(frame().locator('img.shot')).toHaveCount(0, { timeout: 2000 });
  await expect(frame().locator('.row.recent')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.up('Control');
  void first;
});

test('⌫ and Delete close the selected tab and keep the switcher open', async ({ arcline }) => {
  const names = ['alpha', 'beta', 'gamma', 'delta'];
  const pages: Page[] = [];
  for (const n of names) {
    const p = await arcline.context.newPage();
    await p.goto(`${arcline.serverUrl}/page/${n}`);
    await p.bringToFront();
    pages.push(p);
  }
  const ids = await arcline.worker.evaluate(async (ns) => {
    const tabs = await chrome.tabs.query({});
    const out: Record<string, number> = {};
    for (const n of ns) out[n] = tabs.find((t) => t.url?.endsWith(`/page/${n}`))?.id ?? -1;
    // Recent order: delta, gamma, beta, alpha.
    for (const n of ns) await chrome.tabs.update(out[n], { active: true });
    return out;
  }, names);
  const front = pages[3] as Page;
  await front.bringToFront();
  await front.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  const frame = () => front.frames().find((f) => f.url().includes('/tab-switcher.html')) as Frame;
  await expect.poll(() => Boolean(frame()), { timeout: 5_000 }).toBe(true);
  const switcher = frame();
  if (!switcher) throw new Error('switcher frame missing');
  const selected = async () =>
    Number(await switcher.locator('[aria-selected="true"]').getAttribute('data-tab-id'));
  const open = () =>
    arcline.worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id));
  await expect.poll(selected).toBe(ids.gamma);

  // ⌫ closes gamma; beta slides into its place and is selected.
  await front.keyboard.press('Backspace');
  await expect.poll(open).not.toContain(ids.gamma);
  await expect(switcher.locator(`.card[data-tab-id="${ids.gamma}"]`)).toHaveCount(0);
  await expect.poll(selected).toBe(ids.beta);
  // Delete does the same.
  await front.keyboard.press('Delete');
  await expect.poll(open).not.toContain(ids.beta);
  await expect.poll(selected).toBe(ids.alpha);
  expect(front.isClosed()).toBe(false);

  // Still held open: release switches to the tab now selected.
  await front.keyboard.up('Control');
  await expect
    .poll(() =>
      arcline.worker.evaluate(
        async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id,
      ),
    )
    .toBe(ids.alpha);
});

test('⌫ on the tab the switcher is drawn in closes that tab and the switcher', async ({
  arcline,
}) => {
  const other = await arcline.context.newPage();
  await other.goto(`${arcline.serverUrl}/page/alpha`);
  const front = await arcline.context.newPage();
  await front.goto(`${arcline.serverUrl}/page/beta`);
  const frontId = await arcline.worker.evaluate(async () => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url?.endsWith('/page/beta'));
    if (tab?.id !== undefined) await chrome.tabs.update(tab.id, { active: true });
    return tab?.id ?? -1;
  });
  await front.bringToFront();
  await front.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  const frame = () => front.frames().find((f) => f.url().includes('/tab-switcher.html')) as Frame;
  await expect.poll(() => Boolean(frame()), { timeout: 5_000 }).toBe(true);
  await expect(frame().locator('[aria-selected="true"]')).toBeVisible();
  // Back to the first card: the tab in front.
  await front.keyboard.press('ArrowLeft');
  await expect
    .poll(async () =>
      Number(await frame()?.locator('[aria-selected="true"]').getAttribute('data-tab-id')),
    )
    .toBe(frontId);
  await front.keyboard.press('Backspace');
  await expect
    .poll(() => arcline.worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id)))
    .not.toContain(frontId);
  // The page went with its tab; nothing is left to release Control on.
  await front.keyboard.up('Control').catch(() => undefined);
  // The next press opens a new switcher: the old one did not stay open behind the closed tab.
  expect(
    await arcline.worker.evaluate(
      () =>
        (globalThis as { arclineTabSwitcherLast?: { reason?: string } }).arclineTabSwitcherLast
          ?.reason,
    ),
  ).toBe('closed-origin');
});

test('a closing hover sidebar is still in the picture until its fade ends', async ({ arcline }) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/fade`);
  const id = await arcline.worker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]?.id,
    page.url(),
  );
  if (id === undefined) throw new Error('missing tab');
  await arcline.worker.evaluate(
    (tabId) => chrome.tabs.sendMessage(tabId, { arclineOverlay: 'open' }),
    id,
  );
  const panel = page.locator('#arcline-overlay-host .arcline-panel');
  await expect(panel).toHaveCSS('opacity', '1');
  const clear = () =>
    arcline.worker.evaluate(
      async (tabId) => (await chrome.tabs.sendMessage(tabId, { arclinePreviewClear: true })).clear,
      id,
    );
  expect(await clear()).toBe(false);
  // Hold the browser's real fade mid-way to avoid timing the round trip.
  await panel.evaluate((el) => {
    el.addEventListener(
      'transitionrun',
      () => {
        for (const animation of el.getAnimations()) {
          animation.pause();
          animation.currentTime = 50;
        }
      },
      { once: true },
    );
  });
  await arcline.worker.evaluate(
    (tabId) => chrome.tabs.sendMessage(tabId, { arclineOverlay: 'close' }),
    id,
  );
  await expect
    .poll(() => panel.evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBeLessThan(1);
  expect(await panel.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  expect(await clear()).toBe(false);
  await panel.evaluate((el) => {
    for (const animation of el.getAnimations()) animation.finish();
  });
  await expect(panel).toBeHidden();
  await expect.poll(clear).toBe(true);
});

test('the saved picture starts at the page even beside a wide docked sidebar', async ({
  arcline,
}) => {
  await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 459, theme: 'dark' });
  const page = await arcline.context.newPage();
  await page.route('**/solid', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>body{margin:0;background:#20ec41;height:100vh}</style><body></body>',
    }),
  );
  await page.goto(`${arcline.serverUrl}/solid`);
  await expect(
    page.frameLocator('#arcline-overlay-host iframe').locator('.arcline-shell'),
  ).toBeVisible();
  const preview = () =>
    arcline.worker.evaluate(async (url) => {
      const id = (await chrome.tabs.query({ url }))[0]?.id;
      const key = `arcline:preview:${id}`;
      const picture = (await chrome.storage.session.get(key))[key] as
        | { url: string; data: string }
        | undefined;
      if (picture?.url !== url) return;
      const image = await createImageBitmap(await (await fetch(picture.data)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(image, 0, 0);
      // JPEG and WebP conversion affect the exact colour. Even the first few columns
      // must be green throughout, with no dark sidebar tiles or text.
      const pixels = ctx.getImageData(2, 0, 8, image.height).data;
      image.close();
      let leastGreen = 255;
      for (let i = 1; i < pixels.length; i += 4) leastGreen = Math.min(leastGreen, pixels[i] ?? 0);
      return leastGreen;
    }, page.url());
  await expect.poll(preview).toBeGreaterThan(200);
});

test('a resize mask stays in effect through the width badge fade, even after returning to the same size', async ({
  arcline,
}) => {
  await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 280 });
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/badge`);
  const id = await arcline.worker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]?.id,
    page.url(),
  );
  if (id === undefined) throw new Error('Missing tab');
  const read = () =>
    arcline.worker.evaluate(
      (tabId) =>
        chrome.tabs.sendMessage(tabId, { arclinePreviewClear: true }) as Promise<{
          clear: boolean;
          revision: string;
        }>,
      id,
    );
  const badge = page.locator('.arcline-resize-badge');
  await expect(page.frameLocator('.arcline-panel iframe').locator('.arcline-shell')).toBeVisible();
  await expect.poll(async () => (await read()).clear).toBe(true);
  const before = await read();
  await page.mouse.move(278, 300);
  await page.mouse.down();
  await page.mouse.move(330, 300);
  await page.mouse.move(280, 300);
  await expect(badge).toHaveCSS('opacity', '1');
  await badge.evaluate((el) => {
    el.addEventListener(
      'transitionrun',
      () => {
        for (const anim of el.getAnimations()) {
          anim.pause();
          anim.currentTime = 60;
        }
      },
      { once: true },
    );
  });
  await page.mouse.up();
  await expect
    .poll(() => badge.evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBeLessThan(1);
  expect(await badge.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  const fading = await read();
  expect(fading.clear).toBe(false);
  expect(fading.revision).not.toEqual(before.revision);
  await badge.evaluate((el) => {
    for (const anim of el.getAnimations()) anim.finish();
  });
  await expect.poll(async () => (await read()).clear).toBe(true);
});

test('a pinch zoom cannot expose a docked sidebar in a page preview', async ({ arcline }) => {
  await arcline.setSettings({
    sidebarDocked: true,
    overlayWidthPx: 320,
    theme: 'dark',
    switcherPreviews: false,
  });
  const page = await arcline.context.newPage();
  await page.route('**/pinch', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>body{margin:0;background:#20ec41;height:100vh}</style><body></body>',
    }),
  );
  await page.goto(`${arcline.serverUrl}/pinch`);
  await expect(
    page.frameLocator('#arcline-overlay-host iframe').locator('.arcline-shell'),
  ).toBeVisible();
  const tabId = await arcline.worker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]?.id,
    page.url(),
  );
  if (tabId === undefined) throw new Error('Missing test tab');
  const read = () =>
    arcline.worker.evaluate(
      (id) =>
        chrome.tabs.sendMessage(id, { arclinePreviewClear: true }) as Promise<{
          clear: boolean;
          revision: string;
          dockedShare: number;
        }>,
      tabId,
    );
  await expect.poll(async () => (await read()).clear).toBe(true);
  const before = await read();
  expect(before.dockedShare).toBeGreaterThan(0);
  const cdp = await arcline.context.newCDPSession(page);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await expect.poll(() => page.evaluate(() => visualViewport?.scale)).toBe(2);
  expect((await read()).clear).toBe(false);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await expect.poll(() => page.evaluate(() => visualViewport?.scale)).toBe(1);
  await expect.poll(async () => (await read()).clear).toBe(true);
  const reset = await read();
  expect(reset.revision).not.toBe(before.revision);
  // A bitmap may also span two real paints with no intermediate preview query.
  for (const pageScaleFactor of [2, 1]) {
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(pageScaleFactor);
  }
  expect((await read()).revision).not.toBe(reset.revision);
});

test('a click while the switcher list loads cannot press the button behind it', async ({
  arcline,
}) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/covered`);
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
    button.onclick = () => {
      document.title = 'PRESSED';
    };
    const input = document.createElement('input');
    input.id = 'probe';
    document.body.append(button, input);
    input.focus();
  });
  await arcline.worker.evaluate(() => {
    const query = chrome.tabGroups.query.bind(chrome.tabGroups);
    const gate = new Promise<void>((resolve) => {
      Object.assign(globalThis, {
        releaseGroupQuery: () => {
          chrome.tabGroups.query = query;
          resolve();
        },
      });
    });
    chrome.tabGroups.query = (async (options: chrome.tabGroups.QueryInfo) => {
      await gate;
      return query(options);
    }) as typeof chrome.tabGroups.query;
  });
  await page.keyboard.down('Alt');
  try {
    await arcline.pressSwitcherHotkey();
    const switcher = () => page.frames().find((f) => f.url().includes('/tab-switcher.html'));
    await expect.poll(() => Boolean(switcher())).toBe(true);
    const frame = switcher();
    if (!frame) throw new Error('Missing switcher frame');
    await expect(frame.locator('html')).toHaveClass(/frame/);
    await expect(frame.locator('[role="option"]')).toHaveCount(0);
    await page.mouse.click(640, 255);
    expect(await page.title()).not.toBe('PRESSED');
    await page.keyboard.press('Escape');
  } finally {
    await arcline.worker.evaluate(() =>
      (globalThis as unknown as { releaseGroupQuery: () => void }).releaseGroupQuery(),
    );
    await page.keyboard.up('Alt');
  }
  await expect(page.locator('[data-arcline-tab-switcher]')).toHaveCount(0);
  await expect(page.locator('#probe')).toBeFocused();
});
