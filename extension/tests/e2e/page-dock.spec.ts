import type { Page } from '@playwright/test';
import { delayNextFrameToken } from './frame-token';
import { type ArclineFixture, expect, test } from './fixtures';

const SIDEBAR = 280;
const WINDOW = 1280;

/** One box per way a page escapes the room it is given (`data-box`). */
const EVERY_CAUSE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Every cause</title>
<link rel="stylesheet" href="http://other-site.test/wide.css">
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
  .share { width: 25vw; margin-left: calc(50vw - 300px); }
  .share-in-part { --gap: 12px; margin: var(--gap); margin-left: 10vw; }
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
  <div class="share" data-box="a share of the window">aside</div>
  <div class="share-in-part" data-box="a share of the window in one side of a var() shorthand">aside</div>
  <div class="wide" data-box="held wide by a stylesheet of another site">feed</div>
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
  {
    height = 800,
    externalCss = '@media (min-width: 1100px) { .wide { min-width: 1200px; } } .hero { width: 100vw; }',
  }: { height?: number; externalCss?: string } = {},
): Promise<{ page: Page; errors: string[] }> {
  const page = await arcline.context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.route('**/dock-fixture', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  );
  // Without CORS headers the browser applies this stylesheet but lets nobody read it.
  await page.route('http://other-site.test/wide.css', (route) =>
    route.fulfill({
      contentType: 'text/css',
      body: externalCss,
    }),
  );
  await page.goto(`${arcline.serverUrl}/dock-fixture`);
  return { page, errors };
}

const pageLeft = (page: Page) =>
  page.evaluate(() => Math.round(document.body.getBoundingClientRect().left));

const readBoxes = (page: Page): Promise<Record<string, { left: number; width: number }>> =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement & { box?: Element }>('[data-box]')].map((el) => {
        const { left, width } = (el.box ?? el).getBoundingClientRect();
        return [el.dataset.box ?? '', { left: Math.round(left), width: Math.round(width) }];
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

  test('a centered player and its details keep both gutters and the entire chat column beside the dock', async ({
    arcline,
  }) => {
    // A CDN sheet can cap a height-based width in vw. The browser applies it but the content
    // script cannot read its rules. Compare with the same page in a real narrower viewport.
    const css = `
      body { margin: 0; }
      main { min-width: 1152px; }
      section, article { margin-inline: auto; min-width: 1024px; max-width: calc(100vw - 128px);
        width: calc(177.78vh - 4px); display: flex; }
      @media (min-width: 1500px) { section, article { width: calc(177.78vh - 220px); } }
      @media (min-width: 1792px) { section, article { max-width: 1664px; } }
      .film { flex: 1; aspect-ratio: 16 / 9; background: #183048; }
      aside { flex: none; width: 384px; background: #dde; }
      h1 { flex: 1; }
      .readable { margin: auto; width: 100%; max-width: 1440px; }
      .rail { overflow: auto; }
      .strip { margin: auto; width: 1700px; max-width: 1402px; }
    `;
    const html = `<!doctype html><title>Test cinema</title>
      <link rel="stylesheet" href="http://other-site.test/wide.css">
      <main>
        <section data-box="row"><div class="film" data-box="film"></div><aside data-box="chat">Chat</aside></section>
        <article data-box="info"><h1>Sky test</h1><aside data-box="more">Details</aside></article>
        <div class="readable" data-box="text">Fluid text</div>
        <div class="rail"><div class="strip" data-box="strip">Scrollable strip</div></div>
      </main>`;
    const { page, errors } = await openFixture(arcline, html, 1530, {
      externalCss: css,
      height: 1076,
    });
    const before = await readBoxes(page);
    const expected = new Map<number, Awaited<ReturnType<typeof readBoxes>>>();
    for (const inset of [308, 266, 360]) {
      await page.setViewportSize({ width: 1530 - inset, height: 1076 });
      const boxes = await readBoxes(page);
      expect(boxes.chat?.width).toBe(384);
      expect(boxes.film?.width).toBe(1530 - inset - 128 - 384);
      for (const box of Object.values(boxes)) box.left += inset;
      expected.set(inset, boxes);
    }
    await page.setViewportSize({ width: 1530, height: 1076 });
    for (const [overlayWidthPx, boxes] of expected) {
      await arcline.setSettings({ sidebarDocked: true, overlayWidthPx });
      await expect.poll(() => readBoxes(page), { timeout: 3000 }).toEqual(boxes);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1530);
    }
    // Even when the row barely fits, it must not consume the gutters. The wide layout
    // also has a fixed upper bound, so subtracting the inset from every cap is incorrect.
    for (const [width, height, overlayWidthPx] of [
      [1530, 850, 360],
      [1530, 800, 308],
      [1530, 850, 220],
      [1920, 1100, 384],
      [1920, 1100, 240],
    ] as const) {
      await arcline.setSettings({ sidebarDocked: false });
      await expect.poll(() => pageLeft(page)).toBe(0);
      await page.setViewportSize({ width: width - overlayWidthPx, height });
      const boxes = await readBoxes(page);
      for (const box of Object.values(boxes)) box.left += overlayWidthPx;
      await page.setViewportSize({ width, height });
      await arcline.setSettings({ sidebarDocked: true, overlayWidthPx });
      await page.reload();
      await expect
        .poll(() => readBoxes(page), {
          timeout: 3000,
          message: `${width}x${height}, dock ${overlayWidthPx}`,
        })
        .toEqual(boxes);
    }
    await page.setViewportSize({ width: 1530, height: 1076 });
    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => readBoxes(page)).toEqual(before);
    expect(await page.locator('main [style]').count()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('fits late player rows without shrinking unrelated fixed caps', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 308 });
    const { page } = await openFixture(
      arcline,
      `<!doctype html>
      <link rel="stylesheet" href="http://other-site.test/wide.css">
      <main><div><div class="fluid" data-box="fluid"></div></div></main>`,
      1530,
      {
        height: 1076,
        externalCss: `
          body { margin: 0; }
          main { min-width: 1152px; }
          .fluid { width: 100%; max-width: 1402px; min-width: 0; margin-inline: auto; }
          article { min-width: 1024px; max-width: calc(100vw - 128px); width: 160vh; margin-inline: auto; }
        `,
      },
    );
    await expect.poll(() => pageLeft(page)).toBe(308);
    // After the last post-load scan, as when an SPA changes the program without navigating.
    await page.waitForTimeout(4200);
    await page.evaluate(() =>
      document
        .querySelector('main > div')
        ?.insertAdjacentHTML('beforeend', '<article data-box="late">New program</article>'),
    );
    await expect
      .poll(() => readBoxes(page), { timeout: 1200 })
      .toEqual({
        late: { left: 372, width: 1094 },
        fluid: { left: 308, width: 1222 },
      });
  });

  test('a fixed max-width does not consume the dock width a second time', async ({ arcline }) => {
    const { page } = await openFixture(
      arcline,
      `<!doctype html>
      <link rel="stylesheet" href="http://other-site.test/wide.css">
      <div data-box="card">Test card</div>`,
      WINDOW,
      {
        externalCss:
          'body{margin:0} div { width:calc(100vw - 32px); max-width:1080px; margin:auto }',
      },
    );
    await page.setViewportSize({ width: WINDOW - SIDEBAR, height: 800 });
    const card = (await readBoxes(page)).card;
    expect(card).toEqual({ left: 16, width: 968 });
    await page.setViewportSize({ width: WINDOW, height: 800 });
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    await expect
      .poll(() => readBoxes(page), { timeout: 1800 })
      .toEqual({ card: { left: SIDEBAR + 16, width: 968 } });
    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => readBoxes(page)).toEqual({ card: { left: 100, width: 1080 } });
  });

  test('a centered flex row stays clear of the dock when resized narrower than its children min-widths', async ({
    arcline,
  }) => {
    const html = `<!doctype html><title>Theater watch</title>
      <style>
        body { margin: 0; overflow-x: auto; }
        .theater { width: 100%; height: 320px; background: #111; }
        .columns { display: flex; justify-content: center; max-width: 2376px; }
        .primary { flex: 1 1 0; min-width: 853.333px; margin-left: 16px; padding-right: 16px; background: #eef; }
        .secondary { flex: 0 1 auto; width: 518px; min-width: 320px; padding-right: 16px; background: #dde; }
        .badge-row { display: flex; justify-content: flex-end; }
        .badge { display: inline-flex; width: 40px; }
        .badge > span { width: 8px; height: 24px; margin-right: 24px; }
        .scroller { overflow-x: auto; display: flex; }
        .scroller > div { flex: 1 0 auto; min-width: 900px; height: 24px; }
      </style>
      <main>
        <div class="theater" data-box="theater"></div>
        <div class="columns" data-box="columns">
          <div class="primary" data-box="primary">Title and comments</div>
          <div class="secondary" data-box="secondary">Playlist</div>
        </div>
        <div class="scroller"><div data-box="scrollItem">Wide strip A</div><div data-box="scrollItem2">Wide strip B</div></div>
        <div class="badge-row"><div class="badge"><span data-box="badgeIcon"></span></div></div>
      </main>`;
    const { page, errors } = await openFixture(arcline, html, 1500, { height: 900 });
    const before = await readBoxes(page);

    // At 240px (room 1260 > 853.333 + 32 + 320 + 16 = 1221.333), both columns fit naturally.
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 240 });
    await expect.poll(() => pageLeft(page)).toBe(240);
    await expect.poll(async () => (await readBoxes(page)).primary?.left).toBeCloseTo(256, 0);
    expect(await page.locator('.primary').getAttribute('style')).toBeNull();

    // Resizing wider past the combined min-width must shrink the flexible column rather than
    // spilling left under the dock and right past the window.
    for (const width of [320, 400]) {
      await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: width });
      await expect.poll(() => pageLeft(page)).toBe(width);
      await expect
        .poll(async () => {
          const boxes = await readBoxes(page);
          return {
            primaryLeft: boxes.primary?.left ?? 0,
            primaryRight: (boxes.primary?.left ?? 0) + (boxes.primary?.width ?? 0),
            secondaryRight: (boxes.secondary?.left ?? 0) + (boxes.secondary?.width ?? 0),
            secondaryWidth: boxes.secondary?.width ?? 0,
            scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth),
          };
        })
        .toEqual({
          primaryLeft: width + 16,
          primaryRight: 1500 - 336,
          secondaryRight: 1500,
          secondaryWidth: 336,
          scrollWidth: 1500,
        });
    }

    // Intentional horizontal scrollers and small icons are left alone.
    expect(await page.locator('[data-box="scrollItem"]').getAttribute('style')).toBeNull();
    expect(await page.locator('[data-box="badgeIcon"]').getAttribute('style')).toBeNull();

    // Shrinking back where the natural min-widths fit restores the column's original style.
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: 240 });
    await expect.poll(() => pageLeft(page)).toBe(240);
    await expect.poll(() => page.locator('.primary').getAttribute('style')).toBeNull();

    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => readBoxes(page)).toEqual(before);
    expect(await page.locator('main [style]').count()).toBe(0);
    expect(errors).toEqual([]);
  });

  test('rescans CSSOM replacements and nested additions without losing same-rule edits on resize', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page, errors } = await openFixture(
      arcline,
      `<!doctype html><title>Live CSS</title>
      <style>
        .first { width: 30vw }
        @supports (display: grid) { .child { width: 50px } }
        .edited { width: 25vw }
        @media (min-width: 1100px) { .fluid { width: 110px } }
        body { margin: 0 }
      </style>
      <div class="first" data-box="first"></div><div class="child" data-box="child"></div>
      <div class="edited" data-box="edited"></div><div class="fluid" data-box="fluid"></div>`,
    );
    await expect
      .poll(() => readBoxes(page))
      .toMatchObject({
        first: { width: 300 },
        edited: { width: 250 },
        fluid: { width: 1000 },
      });
    await page.evaluate(() => {
      const sheet = document.styleSheets[0] as CSSStyleSheet;
      sheet.deleteRule(0);
      sheet.insertRule('.first { width: 40vw }', 0);
      (sheet.cssRules[1] as CSSSupportsRule).insertRule('.child { width: 20vw }', 1);
      (sheet.cssRules[2] as CSSStyleRule).style.setProperty('width', '15vw', 'important');
      (sheet.cssRules[3] as CSSMediaRule).media.mediaText = '(min-width: 1050px)';
      document.dispatchEvent(new Event('scrollend'));
    });
    const widths = async () => {
      const boxes = await readBoxes(page);
      return Object.values(boxes).map((box) => box.width);
    };
    await expect.poll(widths, { timeout: 3000 }).toEqual([400, 200, 150, 1000]);
    await page.evaluate(() => {
      const rule = document.styleSheets[0]?.cssRules[2] as CSSStyleRule;
      rule.style.setProperty('margin-left', '10vw');
      document.dispatchEvent(new Event('scrollend'));
    });
    await expect
      .poll(async () => (await readBoxes(page)).edited?.left, { timeout: 2000 })
      .toBe(380);
    await arcline.setSettings({ overlayWidthPx: 320 });
    await expect.poll(widths).toEqual([384, 192, 144, 960]);
    expect((await readBoxes(page)).edited?.left).toBe(416);
    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(widths).toEqual([512, 256, 192, 110]);
    expect(
      await page.evaluate(() => {
        const rules = (document.styleSheets[0] as CSSStyleSheet).cssRules;
        const edited = (rules[2] as CSSStyleRule).style;
        return [
          edited.width,
          edited.marginLeft,
          edited.getPropertyPriority('width'),
          (rules[3] as CSSMediaRule).media.mediaText,
        ];
      }),
    ).toEqual(['15vw', '10vw', 'important', '(min-width: 1050px)']);
    expect(errors).toEqual([]);
  });

  test('a page whose script and stylesheet disagree about the width keeps its own layout', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Disagree</title>
      <style>
        body { margin: 0; }
        nav { position: fixed; top: 0; left: 0; width: 64px; height: 100%; background: #eee; }
        nav.wide { width: 256px; }
        main { margin-left: 64px; }
        @media (min-width: 1100px) { main { margin-left: 256px; } }
      </style>
      <nav data-box="nav">nav</nav>
      <main data-box="main">${'<p>A line of text that starts where the content starts.</p>'.repeat(30)}</main>
      <script>if (innerWidth >= 1100) document.querySelector('nav').classList.add('wide');</script>`,
    );
    await expect
      .poll(() => readBoxes(page))
      .toEqual({
        nav: { left: SIDEBAR, width: 256 },
        main: { left: SIDEBAR + 256, width: WINDOW - SIDEBAR - 256 },
      });
  });

  test('click, class changes and scroll settling do not interrupt a page drawer in motion', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Drawer motion</title>
      <style>
        body { margin: 0; min-height: 1400px; }
        #drawer { position: fixed; left: 0; top: 160px; width: 140px; height: 50px;
          background: teal; transition: left 800ms linear, border-radius 800ms linear; }
        #drawer.open { left: 240px; border-radius: 20px; }
      </style>
      <button onclick="document.querySelector('#drawer').classList.add('open')">Show</button>
      <div id="drawer" data-box="drawer">Tray</div>`,
    );
    const drawer = page.locator('#drawer');
    await expect.poll(() => readBoxes(page)).toEqual({ drawer: { left: SIDEBAR, width: 140 } });
    type Motion = { events: string[]; positions: number[] };
    const motion = () => page.evaluate(() => (window as unknown as { motion: Motion }).motion);
    await drawer.evaluate((el) => {
      const log: Motion = { events: [], positions: [] };
      (window as unknown as { motion: Motion }).motion = log;
      for (const type of ['transitionrun', 'transitioncancel', 'transitionend']) {
        el.addEventListener(type, (event) => {
          const e = event as TransitionEvent;
          log.events.push(`${e.propertyName}/${type}`);
        });
      }
      const sample = () => {
        log.positions.push(el.getBoundingClientRect().left);
        if (!log.events.some((e) => e === 'left/transitionend' || e === 'left/transitioncancel'))
          requestAnimationFrame(sample);
      };
      sample();
    });
    await page.getByRole('button', { name: 'Show' }).click();
    await expect.poll(async () => (await motion()).events).toContain('left/transitionrun');
    await page.evaluate(() => {
      window.scrollTo(0, 100);
      document.body.classList.add('scrolled');
      document.querySelector('#drawer')?.setAttribute('aria-busy', 'true');
    });
    await expect(drawer).toHaveCSS('left', `${SIDEBAR + 240}px`);
    await expect(drawer).toHaveCSS('border-top-left-radius', '20px');
    await expect
      .poll(async () =>
        (await motion()).events.some((event) => /left\/transition(end|cancel)/.test(event)),
      )
      .toBe(true);
    const { events, positions } = await motion();
    expect(events).toContain('left/transitionend');
    expect(events).toContain('border-top-left-radius/transitionend');
    expect(events.filter((event) => event.endsWith('transitioncancel'))).toEqual([]);
    expect(positions.some((x) => x > SIDEBAR + 80 && x < SIDEBAR + 160)).toBe(true);

    // Only the page's own motion should animate. Following the dock edge must be immediate.
    await arcline.setSettings({ overlayWidthPx: 350 });
    await expect.poll(() => pageLeft(page)).toBe(350);
    expect.soft((await readBoxes(page)).drawer?.left).toBe(590);
    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => pageLeft(page)).toBe(0);
    expect((await readBoxes(page)).drawer?.left).toBe(240);
    await expect(drawer).toHaveCSS('transition-duration', '0.8s, 0.8s');
  });

  test('what it corrected stays corrected when the page goes on changing', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><html id="top"><title>Alive</title>
      <link rel="stylesheet" href="http://other-site.test/wide.css">
      <style>
        html#top { padding: 0 !important; }
        body { margin: 0; }
        div { height: 40px; }
        .bar { position: fixed; top: 0; left: 10%; width: 80%; transition: all 0.1s; }
        .bar.small { left: 20px; width: 60px; }
        .fought { position: fixed; top: 60px; left: 0; width: 50px; }
      </style>
      <div class="bar" data-box="bar">bar</div>
      <div class="fought">fought over</div>
      <main style="margin-top: 200px">
        <div data-box="sized by script" style="width: ${WINDOW}px">carousel</div>
        <div data-box="sized by an unreadable stylesheet" class="hero">hero</div>
        <p data-box="text">text</p>
      </main>`,
    );
    const full = { left: SIDEBAR, width: WINDOW - SIDEBAR };
    const expected = {
      bar: { left: SIDEBAR + 100, width: 800 },
      'sized by script': full,
      'sized by an unreadable stylesheet': full,
      text: full,
    };
    await expect.poll(() => readBoxes(page)).toEqual(expected);

    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('main > div')) {
        el.style.transform = 'translateY(1px)';
      }
      document.documentElement.style.setProperty('--vh', '8px');
      document.adoptedStyleSheets = [new CSSStyleSheet()];
    });
    await page.waitForTimeout(300);
    expect(await readBoxes(page)).toEqual(expected);

    await page.evaluate(() => {
      document.querySelector('.bar')?.classList.add('small');
      document.querySelector<HTMLElement>('main > div')?.style.setProperty('width', '1280px');
    });
    const small = { ...expected, bar: { left: SIDEBAR + 20, width: 60 } };
    await expect.poll(() => readBoxes(page)).toEqual(small);

    // A page that answers every correction with its own value must not hang the tab.
    const answers = await page.evaluate(async () => {
      const el = document.querySelector<HTMLElement>('.fought');
      let count = 0;
      const put = () => {
        if (!el || el.style.left === '0px' || count >= 5000) return;
        count += 1;
        el.style.left = '0px';
      };
      new MutationObserver(put).observe(el as Node, { attributes: true });
      put();
      await new Promise((resolve) => setTimeout(resolve, 0));
      return count;
    });
    expect(answers).toBeLessThan(200);

    await arcline.setSettings({ sidebarDocked: false });
    await expect
      .poll(() => readBoxes(page))
      .toEqual({
        bar: { left: 20, width: 60 },
        'sized by script': { left: 0, width: WINDOW },
        'sized by an unreadable stylesheet': { left: 0, width: WINDOW },
        text: { left: 0, width: WINDOW },
      });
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

  test('a new page never shows itself without the sidebar, and its scripts notice nothing', async ({
    arcline,
  }) => {
    const html = `<!doctype html><title>First paint</title>
      <style>body { margin: 0; background: #dfd; transition: all 1s; }</style>
      <body><h1>Heading</h1><input>
      <script>
        const input = document.querySelector('input');
        input.focus();
        window.early = { focused: document.activeElement === input, text: document.body.innerText.trim() };
        window.shown = [];
        const end = performance.now() + 700;
        (function sample() {
          const { opacity } = getComputedStyle(document.body);
          const { left } = document.body.getBoundingClientRect();
          if (opacity !== '0') window.shown.push(opacity + ' at ' + Math.round(left));
          if (performance.now() < end) requestAnimationFrame(sample);
          else window.sampled = true;
        })();
      </script>`;
    for (const [sidebarDocked, left] of [
      [true, SIDEBAR],
      [false, 0],
    ] as const) {
      await arcline.setSettings({ sidebarDocked, overlayWidthPx: SIDEBAR });
      const { page } = await openFixture(arcline, html);
      await page.waitForFunction(() => (window as { sampled?: boolean }).sampled);
      const seen = await page.evaluate(() => {
        const w = window as unknown as { shown: string[]; early: object };
        return {
          shown: [...new Set(w.shown)],
          early: w.early,
          sheets: document.adoptedStyleSheets.length,
        };
      });
      expect(seen).toEqual({
        shown: [`1 at ${left}`],
        early: { focused: true, text: 'Heading' },
        sheets: sidebarDocked ? 1 : 0,
      });
      await page.close();
    }
  });

  test('a slow sidebar leaves its backing in place and releases the page before the frame is ready', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR, theme: 'dark' });
    const { holdToken, waitForRequest, releaseToken } = delayNextFrameToken(arcline);
    await holdToken();
    const { page } = await openFixture(
      arcline,
      `<!doctype html><style>body{margin:0}</style><body>Cold tab`,
    );
    const frame = page.locator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    const ready = frame.contentFrame().locator('[data-arcline-ready="true"]');
    for (const remount of [false, true]) {
      if (remount) {
        await holdToken();
        const current = page.frames().find((f) => f.url().includes('/sidepanel.html'));
        if (!current) throw new Error('sidebar not mounted');
        await current.evaluate(() =>
          parent.postMessage({ type: 'arcline:overlay-auth-failed' }, '*'),
        );
      }
      await waitForRequest();
      await expect(page.locator('body')).toHaveCSS('opacity', '1', { timeout: 750 });
      expect(await pageLeft(page)).toBe(SIDEBAR);
      await expect(ready).toHaveCount(0);
      expect(
        await frame.evaluate((el) => {
          const style = getComputedStyle(el);
          const tint = el.parentElement?.querySelector('.arcline-tint');
          return [style.opacity, style.pointerEvents, tint?.getBoundingClientRect().width];
        }),
      ).toEqual(['0', 'none', SIDEBAR]);
      await releaseToken();
      await expect(ready).toBeVisible();
      await expect(frame).toHaveCSS('opacity', '1');
      await expect(frame).toHaveCSS('pointer-events', 'auto');
      await expect(frame.contentFrame().locator('html')).toHaveAttribute('data-theme', 'dark');
    }
  });

  test('a page keeps nothing of the user: neither the way in nor the colours', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    await arcline.worker.evaluate(() =>
      chrome.storage.local.set({
        'arcline:dockedBackground': 'linear-gradient(175deg, rgb(12, 34, 56), rgb(65, 43, 21))',
      }),
    );
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Curious</title><body><script>
        window.heard = [];
        addEventListener('message', (e) => {
          heard.push(JSON.stringify(e.data));
          // Try to kill the sidebar frame by winning the token postMessage race.
          if (e.data && e.data.type === 'arcline:request-token' && e.source) {
            e.source.postMessage({ arclineFrameToken: null }, '*');
            e.source.postMessage({ arclineFrameToken: '0'.repeat(32) }, '*');
          }
        });
      </script>`,
    );
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();
    const seen = await page.evaluate(async () => {
      const root = document.querySelector('#arcline-overlay-host')?.shadowRoot;
      const styles = [...(root?.querySelectorAll('*') ?? [])].map(
        (el) => getComputedStyle(el).background,
      );
      const src = root?.querySelector('iframe')?.src ?? '';
      const own = document.createElement('iframe');
      own.id = 'own';
      own.src = src;
      document.body.append(own);
      await new Promise((resolve) => own.addEventListener('load', resolve));
      const { heard } = window as unknown as { heard: string[] };
      return { text: [root?.innerHTML, ...styles, ...heard].join('\n'), src };
    });
    expect(seen.text).not.toMatch(/12, 34, 56|gradient|[0-9a-f]{32}|overlay-scheme/i);
    expect(seen.src).toMatch(/sidepanel\.html\?mode=overlay#docked=280$/);
    await page.waitForTimeout(800);
    await expect(page.frameLocator('#own').locator('[data-arcline-ready="true"]')).toHaveCount(0);
  });

  test('an SVG file opened by itself is shown as always', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const page = await arcline.context.newPage();
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await page.route('**/file.svg', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="400" height="300"/></svg>',
      }),
    );
    await page.goto(`${arcline.serverUrl}/file.svg`);
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.querySelector('rect') as Element).opacity,
      ),
    ).toBe('1');
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('a resize during startup never releases a zoomed page at the default scale', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      '<!doctype html><style>body{margin:0}</style><p>Zoom</p>',
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    const id = await arcline.worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      if (!tab?.id) throw new Error('No tab');
      await chrome.tabs.setZoom(tab.id, 2.5);
      return tab.id;
    }, page.url());
    await expect.poll(() => pageLeft(page)).toBe(112);
    type ZoomQueue = { replies?: Array<() => void> };
    await arcline.worker.evaluate((tabId) => {
      const original = chrome.tabs.getZoom.bind(chrome.tabs);
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      const replies: Array<() => void> = [];
      (globalThis as ZoomQueue).replies = replies;
      // Isolate the order of the two reads, even if this browser also sends a zoom event on reload.
      Object.assign(chrome.tabs, {
        sendMessage: (
          id: number,
          message: { arclineZoom?: number },
          options?: chrome.tabs.MessageSendOptions,
        ) =>
          id === tabId && message.arclineZoom !== undefined
            ? Promise.resolve()
            : send(id, message, options),
      });
      Object.assign(chrome.tabs, {
        getZoom: (requested: number) =>
          requested !== tabId
            ? original(requested)
            : new Promise<number>((resolve) => replies.push(() => resolve(2.5))),
      });
    }, id);
    await page.reload();
    await expect
      .poll(() => arcline.worker.evaluate(() => (globalThis as ZoomQueue).replies?.length))
      .toBeGreaterThanOrEqual(1);
    await page.setViewportSize({ width: 1250, height: 800 });
    await expect
      .poll(() => arcline.worker.evaluate(() => (globalThis as ZoomQueue).replies?.length))
      .toBeGreaterThanOrEqual(2);
    await arcline.worker.evaluate(() => (globalThis as ZoomQueue).replies?.shift()?.());
    await expect(page.locator('body')).toHaveCSS('opacity', '1');
    expect.soft(await pageLeft(page)).toBe(112);
    await arcline.worker.evaluate(() => {
      for (const reply of (globalThis as ZoomQueue).replies ?? []) reply();
    });
    await expect.poll(() => pageLeft(page)).toBe(112);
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
    await expect.poll(async () => (await readBoxes(page))['fixed bar']?.left).toBe(SIDEBAR / 1.25);

    // The next page is right from its first frame. At 250% there seems to be no room until the zoom is known.
    await arcline.worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      if (tab?.id !== undefined) await chrome.tabs.setZoom(tab.id, 2.5);
    }, page.url());
    await page.route('**/zoomed-*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Zoomed</title><body style="margin:0">text<script>
          window.shown = [];
          (function sample() {
            const { left } = document.body.getBoundingClientRect();
            if (getComputedStyle(document.body).opacity !== '0') shown.push(Math.round(left));
            requestAnimationFrame(sample);
          })();
        </script>`,
      }),
    );
    for (const n of [1, 2, 3]) {
      await page.goto(`${arcline.serverUrl}/zoomed-${n}`);
      await expect.poll(() => pageLeft(page)).toBe(SIDEBAR / 2.5);
      const shown = () =>
        page.evaluate(() => [...new Set((window as unknown as { shown: number[] }).shown)]);
      await expect.poll(async () => (await shown()).length).toBeGreaterThan(0);
      await page.waitForTimeout(200);
      expect(await shown()).toEqual([SIDEBAR / 2.5]);
    }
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
    const atSidebar = () => page.evaluate(() => document.elementFromPoint(100, 300)?.id);
    await expect.poll(atSidebar).toBe('arcline-overlay-host');

    // Frameworks take an open dialog out of the document without closing it.
    await page.evaluate(() => document.querySelector('dialog')?.remove());
    await expect.poll(atSidebar).toBe('arcline-overlay-host');
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();
  });

  test('a dock follows the active modal even when the dialogs open in reverse document order', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      '<!doctype html><body style="margin:0"><dialog id="one"><button>A</button></dialog><dialog id="two"><button>B</button></dialog>',
    );
    const dock = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(dock.locator('[data-arcline-ready="true"]')).toBeVisible();
    const frame = page.frames().find((f) => f.url().includes('/sidepanel.html'));
    if (!frame) throw new Error('Missing dock');
    for (const [id, open, expected] of [
      ['two', true, 'two'],
      ['one', true, 'one'],
      ['one', false, 'two'],
      ['two', false, ''],
    ] as const) {
      await page.locator(`#${id}`).evaluate((dialog, show) => {
        const modal = dialog as HTMLDialogElement;
        if (show) modal.showModal();
        else modal.close();
      }, open);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const hit = document.elementFromPoint(100, 300);
            return [hit?.id, hit?.parentElement?.id];
          }),
        )
        .toEqual(['arcline-overlay-host', expected]);
      expect(frame.isDetached()).toBe(false);
    }
  });

  test('menus that libraries put in a layer over the window open at their button, and stay', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Layers</title>
      <style>
        body { margin: 0; }
        button { margin: 100px 0 0 40px; }
        .layer { position: fixed; inset: 0; }
        .kept { position: fixed; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }
        .empty { position: absolute; top: 0; left: 0; width: 100%; }
        .menu { position: absolute; width: 150px; }
        .middle { display: flex; justify-content: center; }
      </style>
      <div class="kept"></div>
      <button data-into="layer">new layer</button>
      <button data-into="kept">kept layer</button>
      <button data-into="empty">layer without height</button>
      <script>
        const open = (into, left) => {
          const old = into === 'kept' && document.querySelector('.kept');
          const layer = old || document.createElement('div');
          layer.classList.add(into);
          const menu = document.createElement('div');
          menu.className = 'menu';
          menu.dataset.box = into;
          menu.style.left = left + 'px';
          menu.textContent = 'menu';
          layer.append(menu);
          if (!old) document.body.append(layer);
          if (into === 'empty') return;
          const middle = document.createElement('div');
          middle.className = 'middle';
          middle.innerHTML = '<div style="width:200px" data-box="' + into + ' middle">middle</div>';
          layer.append(middle);
        };
        // As menus do that do not follow their button.
        addEventListener('resize', () => document.querySelectorAll('.menu').forEach((m) => m.remove()));
        document.onpointerdown = (e) =>
          e.target.dataset.into && open(e.target.dataset.into, e.target.getBoundingClientRect().left);
      </script>`,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    // At once, while the page is still settling.
    for (const into of ['kept', 'empty', 'layer']) {
      const button = page.locator(`[data-into="${into}"]`);
      const { x } = (await button.boundingBox()) ?? { x: 0 };
      await button.dispatchEvent('pointerdown');
      await button.dispatchEvent('click');
      await expect
        .poll(async () => (await readBoxes(page))[into])
        .toEqual({ left: Math.round(x), width: 150 });
      if (into === 'empty') continue;
      const middle = SIDEBAR + (WINDOW - SIDEBAR) / 2;
      expect((await readBoxes(page))[`${into} middle`]).toEqual({ left: middle - 100, width: 200 });
    }
    await page.waitForTimeout(4500);
    expect(Object.keys(await readBoxes(page))).toHaveLength(5);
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

  test('going back shows the page the way the setting is now', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await page.goto(`${arcline.serverUrl}/page/b`);
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await arcline.setSettings({ sidebarDocked: false });
    await page.goBack();
    await expect.poll(() => pageLeft(page)).toBe(0);
    await arcline.setSettings({ sidebarDocked: true });
    await page.goForward();
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
  });

  test('after an update of the extension the page can have the whole window again', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();
    await arcline.worker.evaluate(() => {
      setTimeout(() => chrome.runtime.reload(), 50);
    });
    const close = page.locator('#arcline-overlay-host .arcline-reload-dismiss');
    await expect(close).toBeVisible();
    await close.click();
    await expect.poll(() => pageLeft(page)).toBe(0);
  });

  test('its own button undocks it', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, EVERY_CAUSE);
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await sidebar.getByTitle('サイドバーを浮かせる (⌃G)').click();
    await expect.poll(() => pageLeft(page)).toBe(0);
    expect((await arcline.getSettings()).sidebarDocked).toBe(false);

    // Also from the hover sidebar that stands in where there is no room.
    await arcline.setSettings({ sidebarDocked: true });
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await page.setViewportSize({ width: 600, height: 800 });
    await expect.poll(() => pageLeft(page)).toBe(0);
    await page.mouse.move(300, 300);
    await page.mouse.move(2, 300);
    // Not a mouse click: after `setViewportSize` the headless browser routes clicks near the bottom
    // of the window past every frame.
    await sidebar.getByTitle('サイドバーを浮かせる (⌃G)').dispatchEvent('click');
    await expect.poll(async () => (await arcline.getSettings()).sidebarDocked).toBe(false);
  });

  test('rewrites var() shorthands with overriding longhands without clobbering either', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Shorthands</title>
      <style>
        :root { --gap: 12px; --pad: 8px; }
        body { margin: 0; }
        .m { margin: var(--gap) 10vw; margin-block-start: 20px; width: 100px; height: 20px; }
        .p { padding: var(--pad) 10vw; padding-top: 5vw; width: 100px; height: 20px; box-sizing: border-box; }
      </style>
      <div class="m">m</div>
      <div class="p">p</div>`,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    const docked = await page.evaluate(() => {
      const m = getComputedStyle(document.querySelector('.m') as Element);
      const p = getComputedStyle(document.querySelector('.p') as Element);
      return {
        marginRight: Number.parseFloat(m.marginRight),
        marginTop: Number.parseFloat(m.marginTop),
        marginBottom: Number.parseFloat(m.marginBottom),
        paddingTop: Number.parseFloat(p.paddingTop),
      };
    });
    const free = WINDOW - SIDEBAR;
    expect(docked.marginRight).toBeCloseTo(free * 0.1, 1);
    expect(docked.marginTop).toBeCloseTo(20, 1);
    expect(docked.marginBottom).toBeCloseTo(12, 1);
    expect(docked.paddingTop).toBeCloseTo(free * 0.05, 1);

    await arcline.setSettings({ sidebarDocked: false });
    await expect.poll(() => pageLeft(page)).toBe(0);

    const undocked = await page.evaluate(() => {
      const m = getComputedStyle(document.querySelector('.m') as Element);
      const p = getComputedStyle(document.querySelector('.p') as Element);
      return {
        marginRight: Number.parseFloat(m.marginRight),
        marginTop: Number.parseFloat(m.marginTop),
        marginBottom: Number.parseFloat(m.marginBottom),
        paddingTop: Number.parseFloat(p.paddingTop),
      };
    });
    expect(undocked.marginRight).toBeCloseTo(WINDOW * 0.1, 1);
    expect(undocked.marginTop).toBeCloseTo(20, 1);
    expect(undocked.marginBottom).toBeCloseTo(12, 1);
    expect(undocked.paddingTop).toBeCloseTo(WINDOW * 0.05, 1);
  });

  test('re-evaluates a zero-height fixed box once it expands', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Expanding banner</title>
      <style>
        body { margin: 0; }
        .banner { position: fixed; top: 0; left: 0; width: 100%; height: 0; background: #c00; }
        .banner.open { height: 48px; }
      </style>
      <div class="banner" data-box="banner">banner</div>`,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await page.evaluate(() => {
      document.querySelector('.banner')?.classList.add('open');
    });
    await expect
      .poll(async () => (await readBoxes(page)).banner)
      .toEqual({ left: SIDEBAR, width: WINDOW - SIDEBAR });
  });

  test('clears hover scheme and backdrop state when switching to docked', async ({ arcline }) => {
    await arcline.setSettings({
      sidebarDocked: false,
      overlayWidthPx: SIDEBAR,
      edgeHoverEnabled: true,
      edgeOpenDelayMs: 30,
    });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Scheme</title><body style="margin:0">page</body>`,
    );
    await page.mouse.move(2, 300);
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('.arcline-shell')).toBeVisible();

    // Seed hover-era values that would otherwise leak the previous Space's scheme/color.
    await page.evaluate(() => {
      const root = document.getElementById('arcline-overlay-host')?.shadowRoot;
      const backing = root?.querySelector<HTMLElement>('.arcline-glass-backing');
      const badge = root?.querySelector<HTMLElement>('.arcline-resize-badge');
      if (backing) backing.style.background = 'rgb(1, 2, 3)';
      badge?.classList.add('light');
    });

    await arcline.setSettings({ sidebarDocked: true });
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);

    const leaked = await page.evaluate(() => {
      const root = document.getElementById('arcline-overlay-host')?.shadowRoot;
      const backing = root?.querySelector<HTMLElement>('.arcline-glass-backing');
      const badge = root?.querySelector<HTMLElement>('.arcline-resize-badge');
      return {
        background: backing?.style.background ?? '',
        light: badge?.classList.contains('light') ?? false,
      };
    });
    expect(leaked).toEqual({ background: '', light: false });
  });

  test('keeps square right corners and keeps the page visible when expanding the stage', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR, theme: 'light' });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Stage transparency</title>
      <style>body { margin: 0; height: 2400px; background: rgb(255, 85, 0); }</style>
      <div>page</div>`,
    );
    await page.emulateMedia({ colorScheme: 'dark' });
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();

    const radiusCollapsed = await page.evaluate(() => {
      const panel = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector<HTMLElement>('.arcline-panel');
      return panel ? getComputedStyle(panel).borderRadius : '';
    });
    expect(radiusCollapsed).toBe('0px');

    // Expand the stage under mismatched OS (dark) vs app theme (light).
    const extFrame = page.frames().find((f) => f.url().includes('/sidepanel.html'));
    expect(extFrame).toBeTruthy();
    await extFrame?.evaluate(() => {
      const shell = document.querySelector<HTMLElement>('.arcline-shell');
      if (shell) shell.dataset.stageExpanded = 'true';
    });
    await page.evaluate(() => {
      const panel = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector<HTMLElement>('.arcline-panel');
      panel?.classList.add('stage-expanded');
    });
    await expect
      .poll(() =>
        extFrame?.evaluate(() => {
          const shell = document.querySelector<HTMLElement>('.arcline-shell');
          return shell ? getComputedStyle(shell).borderRadius : '';
        }),
      )
      .toBe('0px');

    const pixel = await page.screenshot().then((buf) =>
      page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g?.drawImage(img, 0, 0);
        return g ? [...g.getImageData(600, 200, 1, 1).data] : [];
      }, buf.toString('base64')),
    );
    const closeToOrange = (rgb: number[]) =>
      rgb.length === 3 &&
      Math.abs((rgb[0] ?? 0) - 255) <= 2 &&
      Math.abs((rgb[1] ?? 0) - 85) <= 2 &&
      Math.abs((rgb[2] ?? 0) - 0) <= 2;
    expect(closeToOrange(pixel.slice(0, 3)), `got rgb(${pixel.slice(0, 3).join(',')})`).toBe(true);
    expect(
      await extFrame?.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    ).toBe('light dark');
    // Keep opaque backing behind the sidebar column (never covering the page) during stage expansion.
    const backing = await page.evaluate(() => {
      const tint = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector<HTMLElement>('.arcline-panel > .arcline-tint');
      if (!tint) return null;
      const cs = getComputedStyle(tint);
      return { display: cs.display, width: Math.round(tint.getBoundingClientRect().width) };
    });
    expect(backing).toEqual({ display: 'block', width: SIDEBAR });

    // Also verify the opposite mismatch: OS light + app dark theme.
    await page.emulateMedia({ colorScheme: 'light' });
    await arcline.setSettings({ theme: 'dark' });
    await expect
      .poll(() => extFrame?.evaluate(() => document.documentElement.getAttribute('data-theme')))
      .toBe('dark');
    const pixelDark = await page.screenshot().then((buf) =>
      page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g?.drawImage(img, 0, 0);
        return g ? [...g.getImageData(600, 200, 1, 1).data] : [];
      }, buf.toString('base64')),
    );
    expect(
      closeToOrange(pixelDark.slice(0, 3)),
      `got rgb(${pixelDark.slice(0, 3).join(',')})`,
    ).toBe(true);
  });

  test('only the pointer dragging the handle can resize a docked sidebar', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      '<!doctype html><body style="margin:0">Drag</body>',
    );
    const handle = page.locator('#arcline-overlay-host [data-arcline-resize]');
    await expect(handle).toBeVisible();
    await handle.evaluate((el) => {
      for (const [type, clientX] of [
        ['pointerdown', 276],
        ['pointermove', 520],
        ['pointerup', 520],
      ] as const) {
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            clientX,
            pointerId: 1,
            isPrimary: true,
          }),
        );
      }
    });
    expect(await pageLeft(page)).toBe(SIDEBAR);
    await page.mouse.move(SIDEBAR - 4, 200);
    await page.mouse.down();
    await page.mouse.move(350, 200);
    await expect.poll(() => pageLeft(page)).toBe(350);
    await page.evaluate(() => {
      for (const type of ['pointermove', 'pointerup'])
        window.dispatchEvent(new PointerEvent(type, { clientX: 520, pointerId: 1 }));
    });
    expect(await pageLeft(page)).toBe(350);
    await page.mouse.move(390, 200);
    await page.mouse.up();
    await expect.poll(async () => (await arcline.getSettings()).overlayWidthPx).toBe(390);
  });

  test('a cancelled touch resize removes the badge and restores the saved width', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      '<!doctype html><body style="margin:0">Touch</body>',
    );
    const frame = page.locator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(frame.contentFrame().locator('[data-arcline-ready="true"]')).toBeVisible();
    const cdp = await arcline.context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const drag = (type: 'touchStart' | 'touchMove' | 'touchCancel', x?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: 320 }],
      });
    await drag('touchStart', SIDEBAR - 4);
    await drag('touchMove', 365);
    await expect.poll(() => pageLeft(page), { timeout: 1500 }).toBe(365);
    await page.evaluate(() => {
      window.addEventListener(
        'pointerup',
        (event) => {
          if (event.isTrusted && event.pointerType === 'mouse')
            document.body.dataset.mouseUp = String(event.clientX);
        },
        { capture: true, once: true },
      );
    });
    await page.mouse.click(512, 320);
    expect(await page.locator('body').getAttribute('data-mouse-up')).toBe('512');
    await drag('touchMove', 375);
    await expect.poll(() => pageLeft(page), { timeout: 1500 }).toBe(375);
    expect((await arcline.getSettings()).overlayWidthPx).toBe(SIDEBAR);
    await drag('touchCancel');
    await expect.poll(() => pageLeft(page), { timeout: 1500 }).toBe(SIDEBAR);
    await expect(page.locator('#arcline-overlay-host .arcline-resize-badge.visible')).toHaveCount(
      0,
    );
    await expect(frame).toHaveCSS('pointer-events', 'auto');
    await page.mouse.move(482, 220);
    expect(await pageLeft(page)).toBe(SIDEBAR);
    expect((await arcline.getSettings()).overlayWidthPx).toBe(SIDEBAR);
  });

  test('dragging in a narrow window stops before the dock would disappear', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      '<!doctype html><body style="margin:0">Narrow</body>',
      720,
    );
    await expect.poll(() => pageLeft(page)).toBe(SIDEBAR);
    await page.mouse.move(SIDEBAR - 4, 200);
    await page.mouse.down();
    await page.mouse.move(535, 200);
    await page.mouse.up();
    await expect
      .poll(async () => (await arcline.getSettings()).overlayWidthPx, { timeout: 1500 })
      .toBe(360);
    await expect.poll(() => sidebarRect(page)).toEqual({ left: 0, right: 360 });
    expect(await pageLeft(page)).toBe(360);
  });

  test('scrolling inside the docked sidebar or resize edge never scrolls the page', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Scroll contain</title>
      <style>body { margin: 0; height: 3000px; }</style>
      <div>tall page</div>`,
    );
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();

    for (const [x, y, dy] of [
      [140, 400, 500],
      [140, 400, -500],
      [140, 20, 500],
      [140, 780, 500],
      [SIDEBAR - 2, 400, 500],
    ] as const) {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(100);
      const sy = await page.evaluate(() => window.scrollY);
      expect(sy, `wheel at (${x}, ${y}) dy=${dy}`).toBe(0);
    }
  });

  test('native side panel keeps the sidebar left-aligned, resizable, and explains the margin', async ({
    arcline,
  }) => {
    await arcline.setSettings({ overlayWidthPx: 290, theme: 'light' });
    const panel = await arcline.context.newPage();
    await panel.setViewportSize({ width: 440, height: 800 });
    await panel.goto(`chrome-extension://${arcline.extensionId}/sidepanel.html`);
    const shell = panel.locator('.arcline-shell[data-arcline-mode="sidepanel"]');
    await expect(shell).toBeVisible();

    const initialBox = await shell.boundingBox();
    expect(initialBox?.x).toBe(0);
    expect(Math.round(initialBox?.width ?? 0)).toBe(290);

    // Bottom-right help button explains why the native side panel has a margin.
    const helpBtn = panel.locator('[data-arcline-native-help="true"]');
    await expect(helpBtn).toBeVisible();
    await helpBtn.click();
    const helpDialog = panel.locator('[data-arcline-native-help-dialog="true"]');
    await expect(helpDialog).toBeVisible();
    await expect(helpDialog).toContainText('brave://');
    await panel.keyboard.press('Escape');
    await expect(helpDialog).toBeHidden();

    // Drag the right edge within the native side panel and confirm persistence.
    const handle = panel.locator('[data-arcline-native-resize="true"]');
    const handleBox = await handle.boundingBox();
    expect(handleBox).not.toBeNull();
    expect(handleBox?.height ?? 0).toBeGreaterThanOrEqual(700);
    const hx = (handleBox?.x ?? 290) + (handleBox?.width ?? 8) / 2;
    const hy = (handleBox?.y ?? 0) + (handleBox?.height ?? 800) / 2;
    await panel.mouse.move(hx, hy);
    await panel.mouse.down();
    await panel.mouse.move(340, hy, { steps: 5 });
    await panel.mouse.up();
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(340);
    await expect.poll(async () => (await arcline.getSettings()).overlayWidthPx).toBe(340);

    // Narrower than the saved width: clamps cleanly and hides the help button so nothing overlaps.
    await panel.setViewportSize({ width: 300, height: 800 });
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(300);
    await expect(helpBtn).toBeHidden();

    // Clicking the resize handle without dragging must not overwrite a wider saved width.
    await arcline.setSettings({ overlayWidthPx: 500 });
    await panel.setViewportSize({ width: 440, height: 800 });
    await expect.poll(async () => Math.round((await shell.boundingBox())?.width ?? 0)).toBe(440);
    const clickBox = await handle.boundingBox();
    expect(clickBox).not.toBeNull();
    await panel.mouse.click(
      (clickBox?.x ?? 436) + (clickBox?.width ?? 8) / 2,
      (clickBox?.y ?? 0) + 200,
    );
    await panel.waitForTimeout(100);
    expect((await arcline.getSettings()).overlayWidthPx).toBe(500);
    await panel.close();
  });

  test('ignores spoofed hostMetrics docked=false and never leaks scheme while docked', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR, theme: 'light' });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Privacy spoof</title><body style="margin:0">page</body>`,
    );
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();

    const leaked = await page.evaluate(async () => {
      const seen: unknown[] = [];
      window.addEventListener('message', (e) => {
        if ((e.data as { type?: string } | null)?.type === 'arcline:overlay-scheme') {
          seen.push(e.data);
        }
      });
      const iframe = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector<HTMLIFrameElement>('iframe[title="Arcline Sidebar"]');
      iframe?.contentWindow?.postMessage(
        { type: 'arcline:host-metrics', sidebarWidth: 500, docked: false },
        '*',
      );
      await new Promise((r) => setTimeout(r, 250));
      return seen;
    });
    expect(leaked).toEqual([]);
    const width = await sidebar
      .locator('.arcline-shell')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--arcline-sidebar-w'));
    expect(width).toBe(`${SIDEBAR}px`);
  });

  test('a floating sidebar keeps its theme out of public messages and host styles', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: false, overlayWidthPx: SIDEBAR, theme: 'light' });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Hover privacy</title>
      <body><script>
        window.heard = [];
        addEventListener('message', event => heard.push(JSON.stringify(event.data)));
      </script>`,
    );
    await page.locator('#arcline-overlay-host').waitFor();
    await page.mouse.move(1, 250);
    const shell = page.frameLocator('#arcline-overlay-host iframe').locator('.arcline-shell');
    await expect(shell).toHaveAttribute('data-arcline-mode', 'overlay');
    await arcline.setSettings({ theme: 'dark' });
    await expect
      .poll(() => shell.evaluate(() => document.documentElement.dataset.theme))
      .toBe('dark');
    await page.waitForTimeout(200);
    const publicData = await page.evaluate(() => {
      const root = document.getElementById('arcline-overlay-host')?.shadowRoot;
      const { heard } = window as unknown as { heard: string[] };
      return [...heard, root?.querySelector('.arcline-glass-backing')?.getAttribute('style')].join(
        ' ',
      );
    });
    expect(publicData).not.toMatch(/overlay-scheme|background|gradient|[0-9a-f]{32}/i);
  });

  test('previewing a theme does not replace the saved docked background', async ({ arcline }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(arcline, '<!doctype html><title>Draft</title><body>page');
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    const shell = sidebar.locator('.arcline-shell');
    const saved = () =>
      arcline.worker.evaluate(
        async () =>
          (await chrome.storage.local.get('arcline:dockedBackground'))['arcline:dockedBackground'],
      );
    await expect.poll(saved).toMatch(/gradient/);
    const before = await saved();
    await sidebar.getByRole('button', { name: 'テーマカラーを編集' }).click();
    // The same preset is visible in the narrow frame before the host expands it.
    await expect(shell).toHaveAttribute('data-stage-expanded', 'true');
    await sidebar.getByRole('button', { name: 'Active Matter' }).click();
    await expect
      .poll(() => shell.evaluate((el) => getComputedStyle(el).backgroundImage))
      .toMatch(/radial-gradient/);
    await page.waitForTimeout(850); // Cross the 600 ms cache debounce with a real draft on screen.
    expect(await saved()).toBe(before);
    await sidebar.getByRole('button', { name: 'テーマを適用' }).click();
    await expect.poll(saved).toMatch(/radial-gradient/);
  });

  test('toggling docked inside Settings keeps the Settings dialog open and wide', async ({
    arcline,
  }) => {
    await arcline.setSettings({ sidebarDocked: true, overlayWidthPx: SIDEBAR });
    const { page } = await openFixture(
      arcline,
      `<!doctype html><title>Settings dock toggle</title><body style="margin:0">page</body>`,
    );
    const sidebar = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebar.locator('[data-arcline-ready="true"]')).toBeVisible();

    await sidebar.getByRole('button', { name: '設定・アーカイブ・Arcインポート' }).click();
    const dialog = sidebar.locator('dialog.arcline-settings-dialog');
    await expect(dialog).toBeVisible();
    await expect
      .poll(async () => (await dialog.boundingBox())?.width ?? 0)
      .toBeGreaterThanOrEqual(600);
    await sidebar.getByRole('button', { name: /ホバー＆ジェスチャー|Hover & Gestures/ }).click();
    const toggle = sidebar.getByRole('switch', { name: 'サイドバーを常に表示' });
    await expect(toggle).toBeChecked();

    await toggle.click();
    await expect.poll(async () => (await arcline.getSettings()).sidebarDocked).toBe(false);
    await expect(dialog).toBeVisible();
    await expect
      .poll(async () => (await dialog.boundingBox())?.width ?? 0)
      .toBeGreaterThan(SIDEBAR + 100);

    await toggle.click();
    await expect.poll(async () => (await arcline.getSettings()).sidebarDocked).toBe(true);
    await expect(dialog).toBeVisible();
    await expect
      .poll(async () => (await dialog.boundingBox())?.width ?? 0)
      .toBeGreaterThan(SIDEBAR + 100);
  });
});
