import type { Page } from '@playwright/test';
import { join } from 'node:path';
import { expect, test, VISUAL_DIR } from './fixtures';

// The Start Guide's Spaces step: it is checked off by what really happens to Spaces (made, left,
// back), never by clicks on the guide. The commands below are the ones the sidebar's + and its
// dots send.

const toStep = async (onb: Page, id: string) => {
  await expect(onb.getByTestId('onboarding-step-welcome')).toBeVisible();
  await onb.getByTestId('onboarding-language-toggle').locator('[data-value="en"]').click();
  await onb.getByTestId('onboarding-choice-fresh').click();
  while (!(await onb.getByTestId(`onboarding-step-${id}`).isVisible())) {
    await onb.getByTestId('onboarding-next').click();
  }
};

const send = (onb: Page, c: Record<string, unknown>) =>
  onb.evaluate((c) => chrome.runtime.sendMessage({ arclineCommand: c }), c);

const activeUrl = (onb: Page) =>
  onb.evaluate(async () => {
    const own = await chrome.tabs.getCurrent();
    const [t] = await chrome.tabs.query({ active: true, windowId: own?.windowId });
    return t?.url ?? '';
  });

test.describe('Start Guide: Spaces step', () => {
  test('a newcomer makes a Space, comes back to Main, and stays on the guide', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    const errors: string[] = [];
    onb.on('pageerror', (e) => errors.push(e.message));
    await onb.goto(`chrome-extension://${arcline.extensionId}/onboarding.html`);
    await toStep(onb, 'spaces');
    const windowId = await onb.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId);

    // Comes right after the left edge, and asks a newcomer (one Space) to make one.
    await expect(onb.getByRole('heading', { level: 1 })).toHaveText('Sort tabs into Spaces');
    const rows = onb.getByTestId('onboarding-spaces-practice').locator('li');
    await expect(rows.nth(0)).toContainText('press + at the bottom right to make a Space');
    await expect(rows.nth(1)).toContainText('Go back to Main');
    await expect(rows.nth(0)).not.toHaveAttribute('data-done');

    // 1. Make a Space: it opens at once, yet this page stays in front.
    const workId = await send(onb, { type: 'createSpace', windowId, name: 'Work' });
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
    expect(await activeUrl(onb)).toContain('/onboarding.html');

    // 2. Back to Main.
    const mainId = await arcline.worker.evaluate(async (rootId) => {
      const nodes = await chrome.bookmarks.getChildren(rootId);
      return nodes.find((n) => !n.url && n.title === 'Main')?.id;
    }, arcline.rootId);
    expect(mainId).toBeTruthy();
    expect(workId).not.toBe(mainId);
    await send(onb, { type: 'switchSpace', windowId, spaceId: mainId });
    await expect(rows.nth(1)).toHaveAttribute('data-done', 'true');
    await expect(onb.getByTestId('onboarding-spaces-tried')).toBeVisible();
    expect(await activeUrl(onb)).toContain('/onboarding.html');
    await onb.screenshot({ path: join(VISUAL_DIR, 'onboarding-spaces-step.png') });

    // With two Spaces now, the Tab Switcher step mentions the Space rows.
    while (!(await onb.getByTestId('onboarding-step-switcher').isVisible())) {
      await onb.getByTestId('onboarding-next').click();
    }
    await expect(onb.getByTestId('onboarding-switcher-more')).toContainText(
      'The rows below show each Space’s tabs.',
    );
    expect(errors).toEqual([]);
  });

  test('with Spaces already there (an Arc import), it asks to switch away and back', async ({
    arcline,
  }) => {
    const panel = await arcline.openPanel();
    await panel.evaluate(
      (w) =>
        chrome.runtime.sendMessage({
          arclineCommand: { type: 'createSpace', windowId: w, name: 'Work' },
        }),
      arcline.windowId,
    );
    const onb = await arcline.context.newPage();
    await onb.goto(`chrome-extension://${arcline.extensionId}/onboarding.html`);
    await toStep(onb, 'spaces');
    const windowId = await onb.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId);
    const start = await onb.evaluate(
      async (w) =>
        (
          (await chrome.storage.session.get('arcline:activeSpaces'))['arcline:activeSpaces'] as
            | Record<number, string>
            | undefined
        )?.[w as number],
      windowId,
    );
    const spaces = await arcline.worker.evaluate(async (rootId) => {
      const nodes = await chrome.bookmarks.getChildren(rootId);
      return nodes
        .filter((n) => !n.url && n.title !== 'Favorites')
        .map((n) => ({ id: n.id, title: n.title }));
    }, arcline.rootId);
    const home = spaces.find((s) => s.id === start) ?? spaces[0];
    const other = spaces.find((s) => s.id !== home?.id);
    expect(home && other).toBeTruthy();

    await expect(onb.getByText('Your tabs and pins are split into Spaces.')).toBeVisible();
    const rows = onb.getByTestId('onboarding-spaces-practice').locator('li');
    await expect(rows.nth(0)).toContainText('click another dot at the bottom to switch Space');
    await expect(rows.nth(1)).toContainText(`Go back to ${home?.title}`);
    await expect(rows.nth(0)).not.toHaveAttribute('data-done');

    await send(onb, { type: 'switchSpace', windowId, spaceId: other?.id });
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
    await send(onb, { type: 'switchSpace', windowId, spaceId: home?.id });
    await expect(rows.nth(1)).toHaveAttribute('data-done', 'true');
    // Switching to a Space with no tabs shows its own page, so the guide may go behind; coming
    // back brings it to the front again.
    await expect.poll(() => activeUrl(onb)).toContain('/onboarding.html');
  });

  test('making a Space and deleting it again does not count as going back', async ({ arcline }) => {
    const onb = await arcline.context.newPage();
    await onb.goto(`chrome-extension://${arcline.extensionId}/onboarding.html`);
    await toStep(onb, 'spaces');
    const windowId = await onb.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId);
    const rows = onb.getByTestId('onboarding-spaces-practice').locator('li');
    await send(onb, { type: 'createSpace', windowId, name: 'Work' });
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
    await arcline.worker.evaluate(async (rootId) => {
      const work = (await chrome.bookmarks.getChildren(rootId)).find((n) => n.title === 'Work');
      if (work) await chrome.bookmarks.removeTree(work.id);
    }, arcline.rootId);
    // Main is shown again by fallback: row 1 stays done (a Space was made), and row 2 ticks
    // only because the user is back in Main, in order.
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).toHaveAttribute('data-done', 'true');
  });
});
