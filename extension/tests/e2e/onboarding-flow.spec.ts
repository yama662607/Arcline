import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// The Start Guide as a whole: people reload it, leave and come back, finish it with nothing else
// open, and open the real sidebar over it on a narrow window.

const open = async (page: Page, extensionId: string) => {
  await page.goto(`chrome-extension://${extensionId}/onboarding.html`);
  await expect(page.getByTestId('onboarding-root')).toBeVisible();
};

const toStep = async (onb: Page, id: string) => {
  await expect(onb.getByTestId('onboarding-step-welcome')).toBeVisible();
  await onb.getByTestId('onboarding-language-toggle').locator('[data-value="en"]').click();
  await onb.getByTestId('onboarding-choice-fresh').click();
  const target = onb.getByTestId(`onboarding-step-${id}`);
  // The guide is finite. Fail at the missing target rather than cycling until test timeout.
  for (let step = 0; step < 12 && !(await target.isVisible()); step++) {
    await onb.getByTestId('onboarding-next').click();
  }
  await expect(target).toBeVisible();
};

test.describe('Start Guide flow', () => {
  test('a reload carries on at the same step, with the Spaces practice kept', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    await open(onb, arcline.extensionId);
    await toStep(onb, 'spaces');
    const windowId = await onb.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId);
    await onb.evaluate(
      (w) =>
        chrome.runtime.sendMessage({
          arclineCommand: { type: 'createSpace', windowId: w, name: 'Work' },
        }),
      windowId,
    );
    const rows = onb.getByTestId('onboarding-spaces-practice').locator('li');
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');

    // Back and Next: the practice is not asked again from the start.
    await onb.getByTestId('onboarding-back').click();
    await onb.getByTestId('onboarding-next').click();
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(0)).toContainText('to make a Space');
    await expect(rows.nth(1)).toContainText('Go back to Main');

    // A reload lands on the same step, practice and all.
    await onb.reload();
    await expect(onb.getByTestId('onboarding-step-spaces')).toBeVisible();
    await expect(rows.nth(0)).toHaveAttribute('data-done', 'true');
    await expect(rows.nth(1)).not.toHaveAttribute('data-done');
  });

  test('finishing with no other tab keeps the window, and the next guide starts over', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    await open(onb, arcline.extensionId);
    const windowId = await onb.evaluate(async () => (await chrome.tabs.getCurrent())?.windowId);
    for (const p of arcline.context.pages()) if (p !== onb) await p.close();
    await toStep(onb, 'done');
    await onb.getByTestId('onboarding-next').click();
    // The guide tab goes, its window stays with a fresh tab in it.
    await expect
      .poll(() =>
        arcline.worker.evaluate(async (w) => {
          const tabs = await chrome.tabs.query({ windowId: w as number });
          return tabs.map((t) => t.pendingUrl ?? t.url ?? '');
        }, windowId),
      )
      .toEqual([expect.not.stringContaining('onboarding.html')]);

    const again = await arcline.context.newPage();
    await open(again, arcline.extensionId);
    await expect(again.getByTestId('onboarding-step-welcome')).toBeVisible();
  });

  test('the open sidebar does not cover the instructions on a narrow window', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    await onb.setViewportSize({ width: 900, height: 760 });
    await open(onb, arcline.extensionId);
    await toStep(onb, 'spaces');
    const rows = onb.getByTestId('onboarding-spaces-practice');
    await onb.mouse.move(450, 400);
    await onb.mouse.move(1, 400, { steps: 8 });
    const panelRight = () =>
      onb.evaluate(
        () =>
          document
            .getElementById('arcline-overlay-host')
            ?.shadowRoot?.querySelector('[data-arcline-panel]')
            ?.getBoundingClientRect().right ?? 0,
      );
    await expect.poll(panelRight).toBeGreaterThan(100);
    const padding = () =>
      onb.getByTestId('onboarding-step-spaces').evaluate((m) => getComputedStyle(m).paddingLeft);
    // At this width the centred column would sit under the sidebar: it is padded aside.
    await expect.poll(padding).not.toBe('0px');
    // The steps' text moves clear of the sidebar while it is open ...
    await expect
      .poll(async () => ((await rows.boundingBox())?.x ?? 0) - (await panelRight()))
      .toBeGreaterThanOrEqual(0);
    // ... and back once it hides.
    await onb.mouse.move(800, 400, { steps: 5 });
    await expect.poll(panelRight).toBeLessThanOrEqual(0);
    await expect.poll(padding).toBe('0px');
  });

  test('the new-Space dialog over the guide leaves the guide where it is', async ({ arcline }) => {
    const onb = await arcline.context.newPage();
    await onb.setViewportSize({ width: 1280, height: 800 });
    await open(onb, arcline.extensionId);
    await toStep(onb, 'spaces');
    const main = onb.getByTestId('onboarding-step-spaces');
    const paddingPx = () =>
      main.evaluate((m) => Number.parseFloat(getComputedStyle(m).paddingLeft));

    await onb.mouse.move(640, 400);
    await onb.mouse.move(1, 400, { steps: 8 });
    const sidebar = onb.frameLocator('#arcline-overlay-host iframe');
    const plus = sidebar.getByRole('button', { name: 'Create new Space' });
    await expect(plus).toBeVisible();
    // Into the sidebar itself: left on the very edge, it hides again.
    await onb.mouse.move(150, 400, { steps: 4 });
    // Wait for the real inset to be applied and its CSS transition to finish.
    await expect
      .poll(() =>
        main.evaluate((m) => {
          const panel = document
            .getElementById('arcline-overlay-host')
            ?.shadowRoot?.querySelector('[data-arcline-panel]');
          const right = panel?.getBoundingClientRect().right ?? 0;
          const expected = Math.max(0, Math.round(right + 16 - m.getBoundingClientRect().left));
          return (
            right > 100 &&
            expected > 0 &&
            Math.abs(Number.parseFloat(getComputedStyle(m).paddingLeft) - expected) <= 1
          );
        }),
      )
      .toBe(true);
    const before = await paddingPx();
    await plus.click();
    await expect(sidebar.getByRole('dialog')).toBeVisible();
    // The dialog widens the sidebar's frame to the whole window; the guide must not flee from it.
    // Negative observation: the 200ms inset poll and 220ms CSS transition must have time to run.
    await onb.waitForTimeout(800);
    expect(await paddingPx()).toBeLessThanOrEqual(before + 1);
  });

  test('the last step keeps its title clear of the cards on a short window', async ({
    arcline,
  }) => {
    const onb = await arcline.context.newPage();
    await onb.setViewportSize({ width: 1280, height: 640 });
    await open(onb, arcline.extensionId);
    await toStep(onb, 'done');
    const title = onb.getByRole('heading', { level: 1 });
    const cards = onb.getByTestId('onboarding-essentials');
    await expect(cards).toBeVisible();
    await expect
      .poll(async () => {
        const t = await title.boundingBox();
        const c = await cards.boundingBox();
        return t && c && t.y >= 0 ? c.y - (t.y + t.height) : -1;
      })
      .toBeGreaterThanOrEqual(0);
  });
});

test('changing language in either guide updates both open headers', async ({ arcline }) => {
  await arcline.setSettings({ language: 'en' });
  const start = await arcline.context.newPage();
  await open(start, arcline.extensionId);
  const guide = await arcline.context.newPage();
  await guide.goto(`chrome-extension://${arcline.extensionId}/guide.html`);
  const header = guide.getByTestId('guide-root').locator('header.onb-topbar');
  const toggle = start.getByTestId('onboarding-language-toggle');
  for (const section of [toggle, header]) {
    await expect(section.getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  await header.getByRole('button', { name: '日本語' }).click();
  await expect(header).toContainText('使い方');
  await expect(toggle.getByRole('button', { name: '日本語' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await start.bringToFront();
  await toggle.getByRole('button', { name: 'English' }).click();
  await expect(header).toContainText('Guide');
  await expect(header.getByRole('button', { name: 'English' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
