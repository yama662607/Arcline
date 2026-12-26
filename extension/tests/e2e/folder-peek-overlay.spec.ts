import type { Frame, Page } from '@playwright/test';
import { expect, test } from './fixtures';

const WIDTH = 270;

async function seed(arcline: { worker: import('@playwright/test').Worker; rootId: string }) {
  await arcline.worker.evaluate(async (rootId) => {
    const children = await chrome.bookmarks.getChildren(rootId);
    const space = children.find((child) => child.title !== 'Favorites');
    if (!space?.id) throw new Error('default Space missing');
    for (const name of ['PeekA', 'PeekB']) {
      const folder = await chrome.bookmarks.create({ parentId: space.id, title: name });
      for (let i = 0; i < 3; i++) {
        await chrome.bookmarks.create({
          parentId: folder.id,
          title: `${name} Pin ${i}`,
          url: `https://${name.toLowerCase()}-${i}.example/`,
        });
      }
    }
    await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Loose Pin',
      url: 'https://loose.example/',
    });
    await chrome.bookmarks.create({ parentId: rootId, title: 'TargetSpace' });
  }, arcline.rootId);
}

async function openOverlay(page: Page, serverUrl: string): Promise<Frame> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${serverUrl}/page/peek`);
  await expect
    .poll(() => page.evaluate(() => Boolean(document.getElementById('arcline-overlay-host'))))
    .toBe(true);
  await page.mouse.move(400, 320);
  await page.waitForTimeout(80);
  await page.mouse.move(2, 320);
  await expect
    .poll(() => page.frames().find((f) => f.url().includes('sidepanel.html?mode=overlay')))
    .toBeTruthy();
  const frame = page.frames().find((f) => f.url().includes('sidepanel.html?mode=overlay'));
  if (!frame) throw new Error('overlay frame missing');
  await frame.locator('[data-arcline-ready="true"]').waitFor();
  await page.waitForTimeout(400);
  return frame;
}

async function rowCenter(frame: Frame, name: string) {
  const box = await frame.getByRole('button', { name, exact: true }).boundingBox();
  if (!box) throw new Error(`${name} row missing`);
  // Frame coordinates are page coordinates offset by the panel origin (6px when collapsed).
  const expanded = await frame.evaluate(() => window.innerWidth > 700);
  const offset = expanded ? 0 : 6;
  return { x: offset + box.x + box.width / 2, y: offset + box.y + box.height / 2 };
}

/** Records, every animation frame inside the iframe, where the sidebar shell sits on the page. */
async function startShellProbe(frame: Frame) {
  await frame.evaluate(() => {
    const w = window as unknown as { __probe: unknown[]; __probeOn: boolean };
    w.__probe = [];
    w.__probeOn = true;
    const tick = () => {
      if (!w.__probeOn) return;
      const shell = document.querySelector('.arcline-shell');
      const rect = shell?.getBoundingClientRect();
      const expanded = window.innerWidth > 700;
      const offset = expanded ? 0 : 6;
      w.__probe.push({
        t: Math.round(performance.now()),
        iw: window.innerWidth,
        x: rect ? Math.round(offset + rect.x) : null,
        y: rect ? Math.round(offset + rect.y) : null,
        w: rect ? Math.round(rect.width) : null,
        peek: Boolean(document.querySelector('[data-folder-peek]')),
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopShellProbe(frame: Frame) {
  return frame.evaluate(() => {
    const w = window as unknown as {
      __probe: { t: number; iw: number; x: number; y: number; w: number; peek: boolean }[];
      __probeOn: boolean;
    };
    w.__probeOn = false;
    return w.__probe;
  });
}

test.describe('folder peek inside the webpage overlay', () => {
  test.beforeEach(async ({ arcline }) => {
    await arcline.setSettings({
      language: 'en',
      edgeHoverEnabled: true,
      edgeTriggerWidthPx: 6,
      edgeOpenDelayMs: 40,
      edgeCloseDelayMs: 300,
      overlayWidthPx: WIDTH,
      swipeToSwitchSpace: true,
      openEmptySpacePage: false,
    });
    await seed(arcline);
  });

  test('a first cross-frame move can have zero delta, but a stationary replay must not reopen a peek', async ({
    arcline,
  }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const row = frame.getByRole('button', { name: 'PeekA', exact: true });
    const peek = frame.locator('[data-folder-peek]');
    // The sliding panel can pass under the stationary pointer at the edge before
    // its first mouse packet. Simulate Chromium resetting movement on frame entry.
    const leave = () =>
      frame.evaluate(() => window.dispatchEvent(new Event('arcline:pointer-left-sidebar')));
    const move = (x: number) =>
      row.evaluate((target, screenX) => {
        for (const type of ['pointerover', 'pointermove']) {
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerType: 'mouse',
              screenX,
              screenY: 115,
              clientX: screenX,
              clientY: 115,
              movementX: 0,
              movementY: 0,
            }),
          );
        }
      }, x);
    await leave();
    await move(150);
    await expect(peek).toBeVisible();
    await leave();
    await expect(peek).toHaveCount(0);
    await move(150);
    await page.waitForTimeout(260);
    await expect(peek).toHaveCount(0);
    await move(168);
    await expect(peek).toBeVisible();
  });

  test('sidebar shell never jumps while the peek opens and closes', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    await startShellProbe(frame);

    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await expect(frame.locator('[data-folder-peek]')).toBeVisible();
    await page.waitForTimeout(400);
    // Leave the folder downwards onto a plain pin row: the peek must close.
    const loose = await rowCenter(frame, 'Loose Pin');
    await page.mouse.move(loose.x, loose.y, { steps: 4 });
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0, { timeout: 1500 });
    await page.waitForTimeout(300);

    const samples = await stopShellProbe(frame);
    const bad = samples.filter((s) => s.x !== 6 || s.y !== 6 || s.w !== WIDTH);
    console.log(
      'shell samples',
      samples.length,
      'bad',
      bad.length,
      JSON.stringify(bad.slice(0, 12)),
    );
    expect(bad).toEqual([]);
  });

  test('peek closes soon after the pointer leaves it for the page', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 4 });
    const peek = frame.locator('[data-folder-peek] [role="dialog"]');
    await expect(peek).toBeVisible();
    await page.waitForTimeout(450);
    const box = await peek.boundingBox();
    if (!box) throw new Error('peek box missing');
    // Into the peek, then out to the right onto the page.
    await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 6 });
    await page.waitForTimeout(250);
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(1);
    const left = Date.now();
    await page.mouse.move(box.x + box.width + 160, box.y + 60, { steps: 6 });
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0, { timeout: 2000 });
    // 140ms grace + 110ms fade by design; allow for event and polling latency.
    expect(Date.now() - left).toBeLessThan(1000);
    // With the peek gone, the overlay hides too, even though the pointer rests and sends no more moves.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const host = document.getElementById('arcline-overlay-host');
          return Boolean(host?.shadowRoot?.querySelector('.arcline-panel.open'));
        }),
      )
      .toBe(false);
  });

  test('two-finger swipe switches Space while a peek is open', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    await expect(frame.getByRole('button', { name: 'Space: TargetSpace' })).toBeVisible();
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await expect(frame.locator('[data-folder-peek]')).toBeVisible();
    await page.waitForTimeout(300);
    await page.mouse.wheel(95, 0);
    await page.mouse.wheel(60, 0);
    await expect(frame.locator('[data-arcline-ready="true"]')).toHaveAttribute(
      'data-active-space',
      'TargetSpace',
    );
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
  });

  test('leaving a folder for the page before the peek opens leaves nothing behind', async ({
    arcline,
  }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 2 });
    await page.waitForTimeout(60);
    await page.mouse.move(900, a.y, { steps: 2 });
    await page.waitForTimeout(400);
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
    await page.mouse.move(920, a.y + 20, { steps: 2 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            document
              .getElementById('arcline-overlay-host')
              ?.shadowRoot?.querySelector('.arcline-panel.open'),
          ),
        ),
      )
      .toBe(false);
  });

  test('an expanded folder shows no peek', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const peekA = frame.getByRole('button', { name: 'PeekA', exact: true });
    await peekA.click();
    await expect(peekA).toHaveAttribute('aria-expanded', 'true');
    await expect(frame.getByRole('button', { name: 'PeekA Pin 0', exact: true })).toBeVisible();
    // Off the row and back on: the contents are already inline, so no preview.
    const loose = await rowCenter(frame, 'Loose Pin');
    await page.mouse.move(loose.x, loose.y, { steps: 3 });
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 3 });
    await page.waitForTimeout(500);
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
    // A collapsed sibling still previews.
    const b = await rowCenter(frame, 'PeekB');
    await page.mouse.move(b.x, b.y, { steps: 3 });
    await expect(frame.locator('[data-folder-peek] [role="dialog"]')).toHaveAttribute(
      'aria-label',
      'PeekB',
    );
  });

  test('each folder peek lines up with its own row', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const card = frame.locator('[data-folder-peek] [role="dialog"]');
    const offsets: number[] = [];
    for (const name of ['PeekA', 'PeekB', 'PeekA']) {
      const row = await rowCenter(frame, name);
      await page.mouse.move(60, row.y, { steps: 3 });
      await expect(card).toHaveAttribute('aria-label', name);
      await page.waitForTimeout(200);
      const rowBox = await frame.getByRole('button', { name, exact: true }).boundingBox();
      const cardBox = await card.boundingBox();
      if (!rowBox || !cardBox) throw new Error('boxes');
      offsets.push(Math.round(cardBox.y - rowBox.y));
    }
    // The card starts 10px above its row (FolderPeek's anchorTop - 10).
    expect(offsets).toEqual([-10, -10, -10]);
  });

  test('a wide sidebar releases the peek on shrink and keeps the folder clickable', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 560 });
    const page = await arcline.context.newPage();
    await page.setViewportSize({ width: 760, height: 640 });
    await page.goto(`${arcline.serverUrl}/page/peek-narrow`);
    const panel = page.locator('#arcline-overlay-host .arcline-panel');
    await panel.waitFor({ state: 'attached' });
    await page.mouse.move(2, 320);
    const frame = panel.frameLocator('iframe');
    const row = frame.getByRole('button', { name: 'PeekA', exact: true });
    await row.hover();
    // Remain over the row longer than the hover dwell. There is no room for the card.
    await page.waitForTimeout(400);
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
    await expect(panel).not.toHaveClass(/stage-expanded/);
    await row.click();
    await expect(frame.getByText('PeekA Pin 0')).toBeVisible();
    await row.click();
    await frame.getByRole('button', { name: 'Loose Pin' }).hover();
    await page.setViewportSize({ width: 900, height: 640 });
    await row.hover();
    await expect(frame.locator('[data-folder-peek]')).toBeVisible();
    await expect(panel).toHaveClass(/stage-expanded/);
    await page.setViewportSize({ width: 760, height: 640 });
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
    await expect(panel).not.toHaveClass(/stage-expanded/);
  });

  test('the theme dialog stays inside a narrow stage beside a wide sidebar', async ({
    arcline,
  }) => {
    await arcline.setSettings({ overlayWidthPx: 540 });
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    await frame.getByRole('button', { name: 'Edit theme color', exact: true }).click();
    const dialog = frame.locator('dialog.arcline-theme-dialog[open]');
    await expect(dialog).toBeVisible();
    const bounds = () =>
      dialog.evaluate((el) => {
        const { left, right, width } = el.getBoundingClientRect();
        return {
          inside: left >= 0 && right <= innerWidth - 8,
          full: Math.round(width) === 376,
          beside: left >= 540,
        };
      });
    await expect.poll(bounds).toEqual({ inside: true, full: true, beside: true });
    await page.setViewportSize({ width: 700, height: 510 });
    await expect.poll(() => frame.evaluate(() => innerWidth)).toBe(700);
    await expect.poll(bounds).toEqual({ inside: true, full: true, beside: false });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('the peek closes when the sidebar list scrolls under it', async ({ arcline }) => {
    await arcline.worker.evaluate(async (rootId) => {
      const children = await chrome.bookmarks.getChildren(rootId);
      const space = children.find(
        (child) => child.title !== 'Favorites' && child.title !== 'TargetSpace',
      );
      if (!space?.id) throw new Error('default Space missing');
      for (let i = 0; i < 24; i++) {
        await chrome.bookmarks.create({
          parentId: space.id,
          title: `Filler ${i}`,
          url: `https://filler-${i}.example/`,
        });
      }
    }, arcline.rootId);
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await expect(frame.locator('[data-folder-peek]')).toBeVisible();
    // Rest on the preview, then let the list scroll by itself (as when it reveals the active tab).
    const card = frame.locator('[data-folder-peek] [role="dialog"]');
    await page.waitForTimeout(300);
    const box = await card.boundingBox();
    if (!box) throw new Error('peek box missing');
    await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 4 });
    await page.waitForTimeout(250);
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(1);
    await frame.locator('main.arcline-scroll').evaluate((el) => {
      el.scrollTop = 160;
    });
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
  });

  test('typing a sidebar search with a peek open releases the stage', async ({ arcline }) => {
    const page = await arcline.context.newPage();
    const frame = await openOverlay(page, arcline.serverUrl);
    const a = await rowCenter(frame, 'PeekA');
    await page.mouse.move(a.x, a.y, { steps: 4 });
    await expect(frame.locator('[data-folder-peek]')).toBeVisible();
    await expect.poll(() => frame.evaluate(() => window.innerWidth)).toBeGreaterThan(700);
    // The pointer stays put: the search results replace the tree, and the peek with it.
    // Keys go to the peek's search field, which has focus inside the sidebar frame.
    await frame.locator('[data-folder-peek] input').press('Meta+k');
    await page.keyboard.type('Loose');
    await expect(frame.locator('[data-folder-peek]')).toHaveCount(0);
    await expect.poll(() => frame.evaluate(() => window.innerWidth)).toBeLessThan(700);
    await page.keyboard.press('Escape');
    await expect(frame.getByRole('button', { name: 'PeekA', exact: true })).toBeVisible();
    await page.mouse.move(900, 400, { steps: 3 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(
            document
              .getElementById('arcline-overlay-host')
              ?.shadowRoot?.querySelector('.arcline-panel.open'),
          ),
        ),
      )
      .toBe(false);
  });
});
