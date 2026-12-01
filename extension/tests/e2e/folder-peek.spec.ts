import { expect, test } from './fixtures';

test('hovering a folder opens its contents and a search field', async ({ arcline }) => {
  await arcline.worker.evaluate(async (rootId) => {
    const children = await chrome.bookmarks.getChildren(rootId);
    const space = children.find((child) => child.title !== 'Favorites');
    if (!space?.id) throw new Error('default Space missing');
    const folder = await chrome.bookmarks.create({ parentId: space.id, title: 'LLM-API' });
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Kimi API Usage',
      url: 'https://kimi.example/',
    });
  }, arcline.rootId);
  await arcline.setSettings({ language: 'en' });

  const panel = await arcline.openPanel({ width: 960, height: 760 });
  await panel.getByRole('button', { name: 'LLM-API' }).hover();
  const search = panel.getByRole('textbox', { name: /LLM-API/ });
  await expect(search).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Kimi API Usage' })).toBeVisible();

  await search.fill('zzz');
  await expect(panel.getByRole('button', { name: 'Kimi API Usage' })).toHaveCount(0);
  await expect(panel.getByText('No matching items')).toBeVisible();

  await search.fill('Kimi');
  await expect(panel.getByRole('button', { name: 'Kimi API Usage' })).toHaveAttribute(
    'data-active',
    'true',
  );
  await search.press('Enter');
  await expect(panel.locator('[data-folder-peek]')).toHaveCount(0);
});

test('hovering a folder inside the webpage overlay expands the stage and places peek to the right', async ({
  arcline,
}) => {
  await arcline.worker.evaluate(async (rootId) => {
    const children = await chrome.bookmarks.getChildren(rootId);
    const space = children.find((child) => child.title !== 'Favorites');
    if (!space?.id) throw new Error('default Space missing');
    const folder = await chrome.bookmarks.create({ parentId: space.id, title: 'OverlayFolder' });
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Overlay Pin',
      url: 'https://overlay-pin.example/',
    });
  }, arcline.rootId);
  await arcline.setSettings({ language: 'en', edgeOpenDelayMs: 40 });

  const page = await arcline.context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${arcline.serverUrl}/page/folder-peek-overlay`);
  await expect
    .poll(() => page.evaluate(() => Boolean(document.getElementById('arcline-overlay-host'))))
    .toBe(true);

  await page.mouse.move(400, 320);
  await page.waitForTimeout(100);
  await page.mouse.move(2, 320);
  const frame = page.frameLocator('#arcline-overlay-host iframe');
  await expect(frame.locator('[data-arcline-ready="true"]')).toBeVisible();
  await page.waitForTimeout(300);

  await frame.getByRole('button', { name: 'OverlayFolder' }).hover();
  const peek = frame.locator('[data-folder-peek]');
  await expect(peek).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Overlay Pin' })).toBeVisible();

  // Stage expanded to full width so the preview renders cleanly to the right of the sidebar
  const peekBox = await peek.boundingBox();
  expect(peekBox?.x ?? 0).toBeGreaterThan(250);
});
