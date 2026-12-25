import type { Page } from '@playwright/test';
import { type ArclineFixture, expect, test } from './fixtures';

const SIDEBAR = 280;
const WINDOW = 1280;

/** One box per way a page escapes the room it is given (`data-box`). */
const EVERY_CAUSE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Every cause</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 2000px; font: 16px/1.5 system-ui; }
  [data-box] { min-height: 20px; }
  .header { position: fixed; top: 0; left: 0; right: 0; }
  .nav { position: fixed; top: 60px; left: 16px; width: 120px; }
  .auto-left { position: fixed; top: 90px; width: 100%; }
  .right { position: fixed; top: 120px; right: 24px; width: 90px; }
  .centered { position: fixed; top: 150px; left: 50%; width: 300px; transform: translateX(-50%); }
  .column { position: fixed; top: 180px; left: 50%; width: 200px; margin-left: -400px; }
  .app { position: absolute; top: 210px; left: 0; width: 100%; }
  .flow { margin-top: 300px; }
  .bleed { width: 100vw; }
  .pulled { width: 100vw; margin-left: calc(50% - 50vw); }
  .inside { position: relative; height: 40px; }
  .inside > div { position: absolute; left: 10px; width: 50%; }
  .caught { transform: translateZ(0); height: 40px; }
  .caught > div { position: fixed; left: 0; width: 100%; }
  .responsive { width: 200px; }
  @media (min-width: 1100px) { .responsive { width: 700px; } }
</style>
</head>
<body>
  <header class="header" data-box="fixed bar">bar</header>
  <nav class="nav" data-box="fixed at the left">nav</nav>
  <div class="auto-left" data-box="fixed, full width, no left">notice</div>
  <div class="right" data-box="fixed at the right">chat</div>
  <div class="centered" data-box="fixed in the middle by transform">toast</div>
  <div class="column" data-box="fixed in the middle by margin">column</div>
  <div class="column" style="margin-left:0; transform: translateX(-350px); top: 195px"
    data-box="fixed in the middle by an inline transform">column</div>
  <div class="app" data-box="absolute against the window">app</div>
  <main class="flow" data-box="normal flow">text</main>
  <section class="bleed" data-box="as wide as the window">hero</section>
  <div style="width: 600px; margin: 0 auto"><section class="pulled" data-box="pulled out to the window">hero</section></div>
  <div class="inside"><div data-box="absolute in a box">badge</div></div>
  <div class="caught"><div data-box="fixed in a transformed box">bar</div></div>
  <div class="responsive" data-box="sized by a media query">cards</div>
  <x-bar data-box="fixed in a closed shadow root"></x-bar>
  <script>
    customElements.define('x-bar', class extends HTMLElement {
      connectedCallback() {
        const shadow = this.attachShadow({ mode: 'closed' });
        shadow.innerHTML =
          '<div style="position:fixed;bottom:0;left:0;width:100%;height:24px">shadow bar</div>';
        this.box = shadow.firstChild;
      }
    });
  </script>
</body>
</html>`;

async function openFixture(
  arcline: ArclineFixture,
  html: string,
  width = WINDOW,
): Promise<{ page: Page; errors: string[] }> {
  const page = await arcline.context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width, height: 800 });
  await page.route('**/dock-fixture', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  );
  await page.goto(`${arcline.serverUrl}/dock-fixture`);
  return { page, errors };
}

const pageLeft = (page: Page) =>
  page.evaluate(() => Math.round(document.body.getBoundingClientRect().left));

const readBoxes = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement & { box?: Element }>('[data-box]')].map((el) => {
        const { left, width } = (el.box ?? el).getBoundingClientRect();
        return [el.dataset.box, { left: Math.round(left), width: Math.round(width) }];
      }),
    ),
  );

const sidebarRect = (page: Page) =>
  page.evaluate(() => {
    const rect = document
      .querySelector('#arcline-overlay-host')
      ?.shadowRoot?.querySelector('[data-arcline-panel]')
      ?.getBoundingClientRect();
    return rect ? { left: Math.round(rect.left), right: Math.round(rect.right) } : null;
  });

test.describe('Sidebar docked in the page', () => {
  test('lays every kind of box out like a window that much narrower, and puts all of it back', async ({
    arcline,
  }) => {
    const { page: narrow } = await openFixture(arcline, EVERY_CAUSE, WINDOW - SIDEBAR);
    const expected = Object.fromEntries(
      Object.entries(await readBoxes(narrow)).map(([name, box]) => [
        name,
        { left: box.left + SIDEBAR, width: box.width },
      ]),
    );
    await narrow.close();

    const { page, errors } = await openFixture(arcline, EVERY_CAUSE);
    const markup = () =>
      page.evaluate(() => {
        const copy = document.documentElement.cloneNode(true) as HTMLElement;
        copy.querySelector('#arcline-overlay-host')?.remove();
        // The same declarations, however the attribute spells them.
        for (const el of copy.querySelectorAll<HTMLElement>('[style]')) {
          el.setAttribute('style', el.style.cssText);
        }
        return copy.outerHTML;
      });
    const boxesBefore = await readBoxes(page);
    const markupBefore = await markup();

    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    await expect.poll(() => readBoxes(page)).toEqual(expected);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(WINDOW);
    await expect.poll(() => sidebarRect(page)).toEqual({ left: 0, right: SIDEBAR });

    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => readBoxes(page)).toEqual(boxesBefore);
    expect(await markup()).toBe(markupBefore);
    expect(errors).toEqual([]);
  });

  test('is there from the start on the next page, and follows its width', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();

    await page.goto(`${arcline.serverUrl}/page/b`);
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    await arcline.setSettings({ overlayWidthPx: 360 });
    await expect.poll(() => pageLeft(page)).toBe(360);
    await expect.poll(() => sidebarRect(page)).toEqual({ left: 0, right: 360 });
  });

  test('keeps its size on a zoomed page', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await page.bringToFront();
    await arcline.worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      if (tab?.id !== undefined) await chrome.tabs.setZoom(tab.id, 1.25);
    }, page.url());
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR / 1.25);
    await expect
      .poll(async () => (await readBoxes(page))['fixed bar']?.left)
      .toBe(SIDEBAR / 1.25);
  });

  test('menus, drawers and dialogs opened later stay clear of it', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Later</title>
      <style>
        body { margin: 0; }
        .drawer { position: fixed; top: 0; left: 0; width: 260px; height: 100%; transform: translateX(-100%); transition: transform 0.1s; }
        .drawer.open { transform: none; }
        dialog { width: 400px; }
      </style>
      <button id="menu-button" style="margin: 100px 0 0 40px">menu</button>
      <div class="drawer" data-box="drawer">drawer</div>
      <dialog data-box="dialog">dialog</dialog>
      <script>
        document.querySelector('#menu-button').onclick = (e) => {
          const { left, bottom } = e.target.getBoundingClientRect();
          const menu = document.createElement('div');
          menu.dataset.box = 'menu';
          menu.style.cssText = 'position:absolute;width:150px;left:' + left + 'px;top:' + bottom + 'px';
          menu.textContent = 'menu';
          document.body.append(menu);
        };
      </script>`,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    await page.click('#menu-button');
    const button = await page.locator('#menu-button').boundingBox();
    expect(Math.round(button?.x ?? 0)).toBe(SIDEBAR + 40);
    await expect.poll(async () => (await readBoxes(page)).menu?.left).toBe(SIDEBAR + 40);

    await page.evaluate(() => document.querySelector('.drawer')?.classList.add('open'));
    await expect.poll(async () => (await readBoxes(page)).drawer?.left).toBe(SIDEBAR);

    await page.evaluate(() => document.querySelector('dialog')?.showModal());
    const middle = SIDEBAR + (WINDOW - SIDEBAR) / 2;
    await expect
      .poll(async () => {
        const box = (await readBoxes(page)).dialog;
        return box && box.left + box.width / 2;
      })
      .toBe(middle);
    // Everything outside a modal dialog is dead to clicks; the sidebar must not be.
    await expect
      .poll(() => page.evaluate(() => document.elementFromPoint(100, 300)?.id))
      .toBe('arcline-overlay-host');
  });

  test('gives the page the whole window when there is no room, and in full screen', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Room</title><body style="margin:0">
       <button onclick="document.querySelector('#video').requestFullscreen()">full</button>
       <div id="video">video</div>`,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    await page.click('button');
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await expect.poll(() => pageLeft(page)).toBe(0);
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    await page.setViewportSize({ width: 600, height: 800 });
    await expect.poll(() => pageLeft(page)).toBe(0);
    await page.setViewportSize({ width: WINDOW, height: 800 });
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
  });

  test('its own button undocks it', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await sidebar.getByTitle('サイドバーを浮かせる (⌃G)').click();
    await expect.poll(() => pageLeft(page)).toBe(0);
    expect((await arcline.getSettings()).sidebarDocked).toBe(false);
  });
});
