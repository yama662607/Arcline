import { expect, test } from './fixtures';

// Shortcuts the content script matches itself. A web page can make keyboard events of its own, so
// only keys the person really pressed may drive Arcline.
test('a key event made by the page does not open the Command Bar', async ({ arcline }) => {
  await arcline.setSettings({ customShortcuts: { openCommandBar: 'ctrl+shift+k' } });
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/keys`);
  await page.bringToFront();
  const bar = page.locator('#arcline-overlay-host iframe[title="Arcline Command Bar"]');

  // The real key works, so the silence below means something.
  await expect
    .poll(async () => {
      await page.keyboard.press('Control+Shift+KeyK');
      await page.waitForTimeout(200);
      return bar.isVisible();
    })
    .toBe(true);
  // Nor may an Escape of the page's own close the bar the person opened.
  await page.evaluate(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await page.waitForTimeout(500);
  await expect(bar).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();

  await page.evaluate(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'K',
        code: 'KeyK',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.waitForTimeout(800);
  await expect(bar).toBeHidden();
});
