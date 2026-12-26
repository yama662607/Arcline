import { expect, test } from './fixtures';

for (const scale of [1, 2]) {
  test.describe(`DPR ${scale}`, () => {
    test.use({ displayScale: scale });

    for (const docked of [true, false]) {
      test(`rapid zoom keeps the same ${docked ? 'docked' : 'hover'} frame at its intended size`, async ({
        arcline,
      }) => {
        const width = docked ? 240 : 290;

        await arcline.setSettings({
          sidebarDocked: docked,
          overlayWidthPx: width,
          edgeOpenDelayMs: 25,
        });
        const page = await arcline.context.newPage();
        const [w, h] = await page.evaluate(() => [innerWidth, innerHeight] as const);
        expect(w).toBeGreaterThanOrEqual(960);
        expect(h).toBeGreaterThan(360);
        const height = docked ? h : h - 12;
        await page.goto(`${arcline.serverUrl}/page/zoom`);
        const tabId = await arcline.worker.evaluate(
          async (url) => (await chrome.tabs.query({ url }))[0]?.id,
          page.url(),
        );
        if (tabId === undefined) throw new Error('No zoom target');
        const panel = page.locator('#arcline-overlay-host .arcline-panel');
        await panel.waitFor({ state: 'attached' });
        if (!docked) await page.mouse.move(2, 340);
        await expect(
          panel.frameLocator('iframe').locator('[data-arcline-ready="true"]'),
        ).toBeVisible();
        const frame = page.frames().find((f) => f.url().includes('/sidepanel.html'));
        if (!frame) throw new Error('Missing sidebar frame');
        const dimensions = () => frame.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
        expect(await dimensions()).toEqual([width, height, scale]);
        const zoom = async (factor: number, expectedWidth = width) => {
          const actual = await arcline.worker.evaluate(
            async ({ id, factor }) => {
              await chrome.tabs.setZoom(id, factor);
              return chrome.tabs.getZoom(id);
            },
            { id: tabId, factor },
          );
          expect(actual).toBeCloseTo(factor, 2);
          await expect
            .poll(() =>
              panel.evaluate(
                (el, ratio) =>
                  Math.round((el.getBoundingClientRect().width * devicePixelRatio) / ratio),
                scale,
              ),
            )
            .toBe(expectedWidth);
        };
        for (const factor of [1.5, 0.75, 1, 2, 1.25, 1]) await zoom(factor);
        // Ignore the in-flight OOPIF paint, but catch a late reply changing an already correct frame.
        await expect.poll(dimensions).toEqual([width, height, scale]);
        await page.waitForTimeout(200);
        expect(await dimensions()).toEqual([width, height, scale]);

        // At 250% the zoomed page viewport alone would be too small for docking.
        await zoom(2.5);
        await expect.poll(dimensions).toEqual([width, height, scale * 2.5]);
        // Let the large zoom reach the compositor before reversing it. The burst above
        // intentionally skips this, to surface stale out-of-process frame sizes.
        await page.mouse.move(40, 200);
        await frame.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        await zoom(1);
        await expect.poll(dimensions).toEqual([width, height, scale]);
        await page.mouse.move(60, 210);
        const settings = frame.getByRole('button', { name: '設定・アーカイブ・Arcインポート' });
        await expect
          .poll(async () => {
            await settings.hover();
            return settings.evaluate((el) => el.matches(':hover'));
          })
          .toBe(true);
        await settings.click();
        await expect(frame.locator('dialog[data-arcline-settings-dialog="true"]')).toBeVisible();
        await expect.poll(dimensions).toEqual([w, h, scale]);
        for (const factor of [1.5, 1]) {
          await zoom(factor, w);
          await expect.poll(dimensions).toEqual([w, h, scale * factor]);
          await expect
            .poll(() =>
              frame
                .locator('.arcline-shell')
                .evaluate((el) => Math.round(el.getBoundingClientRect().width)),
            )
            .toBe(width);
        }
        await page.keyboard.press('Escape');
        await expect.poll(dimensions).toEqual([width, height, scale]);
      });
    }
  });
}

test('the Command Bar and tab switcher cover a zoomed page at their normal size', async ({
  arcline,
}) => {
  const page = await arcline.context.newPage();
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto(`${arcline.serverUrl}/page/zoom-surfaces`);
  await page.locator('#arcline-overlay-host').waitFor();
  await page.bringToFront();
  const id = await arcline.worker.evaluate(
    async (url) => (await chrome.tabs.query({ url }))[0]?.id,
    page.url(),
  );
  if (id === undefined) throw new Error('No zoom target');
  const zoom = async (factor: number) =>
    arcline.worker.evaluate(({ id, factor }) => chrome.tabs.setZoom(id, factor), { id, factor });
  const size = async (url: string) =>
    page
      .frames()
      .find((f) => f.url().includes(url))
      ?.evaluate(() => [innerWidth, innerHeight]);
  await zoom(1.5);
  await arcline.worker.evaluate(
    (id) => chrome.tabs.sendMessage(id, { arclineCommandBar: 'open' }),
    id,
  );
  const input = page.frameLocator('iframe[title="Arcline Command Bar"]').getByRole('combobox');
  await expect(input).toBeFocused();
  await expect.poll(() => size('/command-bar.html')).toEqual([1280, 760]);
  await input.fill('test');
  await zoom(2);
  await expect(input).toHaveValue('test');
  await expect.poll(() => size('/command-bar.html')).toEqual([1280, 760]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  await page.evaluate(() => document.querySelector('h1')?.setAttribute('tabindex', '0'));
  await page.locator('h1').focus();
  await page.keyboard.down('Control');
  await arcline.pressSwitcherHotkey();
  await expect.poll(() => size('/tab-switcher.html')).toEqual([1280, 760]);
  await page.keyboard.press('Escape');
  await page.keyboard.up('Control');
  await expect
    .poll(() => page.frames().some((f) => f.url().includes('/tab-switcher.html')))
    .toBe(false);
  await expect(page.locator('h1')).toBeFocused();
});
