import { expect, test } from './fixtures';

test('moving a docked tab between windows rebinds its sidebar in both directions', async ({
  arcline,
}) => {
  await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 280 });
  const origin = await arcline.context.newPage();
  await origin.goto(`${arcline.serverUrl}/page/origin`);
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/moving`);
  const sidebar = page
    .frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]')
    .locator('.arcline-shell');
  await expect(sidebar).toContainText('Arcline Page ORIGIN');
  const { tabId, source, target } = await arcline.worker.evaluate(async (url) => {
    const [host] = await chrome.tabs.query({ url: `${url}/page/moving` });
    const other = await chrome.windows.create({ url: `${url}/page/target`, focused: false });
    if (host?.id === undefined || other?.id === undefined)
      throw new Error('Failed to create two windows');
    return { tabId: host.id, source: host.windowId, target: other.id };
  }, arcline.serverUrl);
  expect(target).not.toBe(source);
  await expect
    .poll(() =>
      arcline.worker.evaluate(
        async (windowId) => (await chrome.tabs.query({ windowId })).map((t) => t.title),
        target,
      ),
    )
    .toContain('Arcline Page TARGET');
  const move = async (windowId: number) => {
    await arcline.worker.evaluate(
      async ({ tabId, windowId }) => {
        await chrome.tabs.move(tabId, { windowId, index: -1 });
        await chrome.tabs.update(tabId, { active: true });
      },
      { tabId, windowId },
    );
    await page.bringToFront();
  };
  await expect(sidebar).not.toContainText('Arcline Page TARGET');
  await move(target);
  await expect(sidebar).toContainText('Arcline Page TARGET');
  await expect(sidebar).toContainText('Arcline Page MOVING');
  await expect(sidebar).not.toContainText('Arcline Page ORIGIN');
  await origin.evaluate(() => {
    document.title = 'Changed while away';
  });
  await page.evaluate(() => {
    document.title = 'Changed after move';
  });
  await expect(sidebar).toContainText('Changed after move');
  await expect(sidebar).not.toContainText('Changed while away');
  await move(source);
  await expect(sidebar).toContainText('Changed while away');
  await expect(sidebar).toContainText('Changed after move');
  await expect(sidebar).not.toContainText('Arcline Page TARGET');
});

test('a live native panel registers its window again when the worker restarts', async ({
  arcline,
}) => {
  const panel = await arcline.context.newPage();
  await panel.goto(`chrome-extension://${arcline.extensionId}/sidepanel.html`);
  await expect(panel.locator('[data-arcline-ready="true"]')).toBeVisible();
  const reported = () =>
    panel.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({ arclineGetZoom: true });
      return result.nativeSidePanelOpen;
    });
  await expect.poll(reported).toBe(true);
  type Marked = { arclineTestBeforeStop?: boolean };
  await arcline.worker.evaluate(() => {
    (globalThis as Marked).arclineTestBeforeStop = true;
  });
  const cdp = await arcline.context.newCDPSession(panel);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await expect.poll(reported, { timeout: 3000 }).toBe(true);
  expect(
    await arcline.worker.evaluate(() => (globalThis as Marked).arclineTestBeforeStop),
  ).toBeUndefined();
  await expect(panel.locator('[data-arcline-ready="true"]')).toBeVisible();
});
