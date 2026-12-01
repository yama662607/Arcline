import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXT_ROOT = resolve(__dirname, '..');
const REPO_ROOT = resolve(EXT_ROOT, '..');
const DIST_DIR = resolve(EXT_ROOT, 'dist');
const BASE_OUT_DIR = resolve(REPO_ROOT, 'docs/screenshots');
const CWS_EN_DIR = resolve(REPO_ROOT, 'release/cws-screenshots/en');
const CWS_JA_DIR = resolve(REPO_ROOT, 'release/cws-screenshots/ja');
const MAC_BRAVE = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';

const FAVORITES = [
  ['Arcline', 'https://github.com/yama662607/Arcline'],
  ['Amazon', 'https://www.amazon.co.jp/'],
  ['ChatGPT', 'https://chatgpt.com/'],
  ['YouTube', 'https://www.youtube.com/'],
  ['Notion', 'https://www.notion.so/'],
  ['Gmail', 'https://mail.google.com/'],
  ['Calendar', 'https://calendar.google.com/'],
  ['GitHub', 'https://github.com/'],
];

/** Homepages visited once so Chrome's favicon cache can paint real marks. */
const FAVICON_WARMUP = [
  ...FAVORITES.map(([, url]) => url),
  'https://developer.chrome.com/',
  'https://oklch.com/',
  'https://are.na/',
];

function copyFor(lang) {
  if (lang === 'ja') {
    return {
      work: '仕事',
      design: 'デザイン',
      reading: '読書',
      folder: '今週',
      noteTitle: 'Arcline',
      noteKicker: '',
      noteLead: '',
      noteItems: [],
      issueTitle: 'Amazon',
      issueLead: '',
      studyTitle: 'ChatGPT',
      studyLead: '仕事は落ち着いた炭色。デザインの Space だけ、少し緑を足す。',
      docsTitle: 'サイドパネル API',
      colorTitle: 'OKLCH カラー',
      arenaTitle: 'Are.na',
      paperTitle: 'arXiv',
      query: 'サイド',
    };
  }
  return {
    work: 'Work',
    design: 'Design',
    reading: 'Reading',
    folder: 'This week',
    noteTitle: 'Arcline',
    noteKicker: '',
    noteLead: '',
    noteItems: [],
    issueTitle: 'Amazon',
    issueLead: '',
    studyTitle: 'ChatGPT',
    studyLead: 'Work stays a quiet charcoal. Only the Design space picks up a little green.',
    docsTitle: 'Side Panel API',
    colorTitle: 'OKLCH Color',
    arenaTitle: 'Are.na',
    paperTitle: 'arXiv',
    query: 'side',
  };
}

function scenesFor(copy) {
  return {
    note: {
      url: 'https://github.com/yama662607/Arcline',
      title: copy.noteTitle,
      kind: 'note',
    },
    issue: {
      url: 'https://www.amazon.co.jp/',
      title: copy.issueTitle,
      kind: 'issue',
    },
    study: {
      url: 'https://chatgpt.com/',
      title: copy.studyTitle,
      kind: 'study',
    },
  };
}

function hexToUnit(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Theme colors taken from the owner's live Spaces. Names and pins stay generic. */
function arcGradient(hexes, { appearance = 'light', intensity = 56, grain = 0, harmony = 'analogous' } = {}) {
  return {
    background: {
      single: {
        _0: {
          contentOverBackgroundAppearance: appearance,
          style: {
            color: {
              _0: {
                blendedGradient: {
                  _0: {
                    baseColors: hexes.map((hex) => {
                      const [red, green, blue] = hexToUnit(hex);
                      return { red, green, blue, alpha: 1 };
                    }),
                    modifiers: { intensityFactor: intensity / 100, noiseFactor: grain / 100 },
                    wheel: harmony === 'complementary' ? { complimentary: {} } : { analogous: {} },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

function tabItem(id, parentID, title, url) {
  return {
    id,
    parentID,
    data: { tab: { savedTitle: title, savedURL: url } },
  };
}

function demoSidebar(copy) {
  const scenes = scenesFor(copy);
  const favItems = FAVORITES.map(([title, url], index) =>
    tabItem(`fav-${index + 1}`, 'top-apps', title, url),
  );
  const items = [
    'top-apps',
    { id: 'top-apps', childrenIds: favItems.map((item) => item.id) },
    ...favItems.flatMap((item) => [item.id, item]),
    'pinned-work',
    { id: 'pinned-work', childrenIds: ['folder-week', 'pin-docs'] },
    'folder-week',
    {
      id: 'folder-week',
      parentID: 'pinned-work',
      title: copy.folder,
      childrenIds: ['pin-note', 'pin-issue'],
      data: { list: {} },
    },
    'pin-note',
    tabItem('pin-note', 'folder-week', copy.noteTitle, scenes.note.url),
    'pin-issue',
    tabItem('pin-issue', 'folder-week', copy.issueTitle, scenes.issue.url),
    'pin-docs',
    tabItem(
      'pin-docs',
      'pinned-work',
      copy.docsTitle,
      'https://developer.chrome.com/docs/extensions/reference/api/sidePanel',
    ),
    'pinned-design',
    { id: 'pinned-design', childrenIds: ['pin-study', 'pin-oklch', 'pin-arena'] },
    'pin-study',
    tabItem('pin-study', 'pinned-design', copy.studyTitle, scenes.study.url),
    'pin-oklch',
    tabItem('pin-oklch', 'pinned-design', copy.colorTitle, 'https://oklch.com/'),
    'pin-arena',
    tabItem('pin-arena', 'pinned-design', copy.arenaTitle, 'https://www.are.na/'),
    'pinned-reading',
    { id: 'pinned-reading', childrenIds: ['pin-arxiv'] },
    'pin-arxiv',
    tabItem('pin-arxiv', 'pinned-reading', copy.paperTitle, 'https://arxiv.org/'),
  ];
  return {
    sidebar: {
      containers: [
        { global: {} },
        {
          spaces: [
            'space-work',
            {
              id: 'space-work',
              title: copy.work,
              containerIDs: ['pinned', 'pinned-work', 'unpinned', 'unpinned-work'],
              customInfo: {
                iconType: { icon: 'code' },
                windowTheme: arcGradient(['#e3c140', '#21b9e2', '#8756e5'], {
                  appearance: 'light',
                  intensity: 56,
                  grain: 65,
                  harmony: 'complementary',
                }),
              },
            },
            'space-design',
            {
              id: 'space-design',
              title: copy.design,
              containerIDs: ['pinned', 'pinned-design', 'unpinned', 'unpinned-design'],
              customInfo: {
                iconType: { icon: 'sparkles' },
                windowTheme: arcGradient(['#29e7a3', '#40d5e7', '#5de75e'], {
                  appearance: 'light',
                  intensity: 80,
                  grain: 0,
                  harmony: 'analogous',
                }),
              },
            },
            'space-reading',
            {
              id: 'space-reading',
              title: copy.reading,
              containerIDs: ['pinned', 'pinned-reading', 'unpinned', 'unpinned-reading'],
              customInfo: {
                iconType: { icon: 'book' },
                windowTheme: arcGradient(['#f35473', '#ed9c52', '#f354d1'], {
                  appearance: 'light',
                  intensity: 39,
                  grain: 0,
                  harmony: 'analogous',
                }),
              },
            },
          ],
          topAppsContainerIDs: ['top-apps'],
          items,
        },
      ],
    },
  };
}

async function dismissBanners(page) {
  const selectors = ['#sp-cc-accept', 'button:has-text("Accept")', 'button:has-text("Agree")', 'button:has-text("同意")', 'button:has-text("承諾")'];
  for (const sel of selectors) {
    const button = page.locator(sel).first();
    if (await button.isVisible().catch(() => false)) {
      await button.click({ timeout: 1000 }).catch(() => undefined);
    }
  }
}

async function iconData(domain) {
  const res = await fetch(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`);
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:image/png;base64,${buf.toString('base64')}`;
}

function toolsPoster(lang, icons) {
  const ja = lang === 'ja';
  const copy = ja
    ? {
        title: '追加機能',
        aiTitle: 'Agent Skill',
        aiBody: 'Claude Code や Codex などの AI エージェントが、Space やお気に入り、ピン留めを編集できます。',
        rayTitle: 'Raycast 拡張',
        rayBody: 'どのアプリからでも、Arcline のお気に入りやタブを開け、検索もできます。',
      }
    : {
        title: 'Additional features',
        aiTitle: 'Agent Skill',
        aiBody: 'AI agents such as Claude Code and Codex can edit your Spaces, favorites, and pins.',
        rayTitle: 'Raycast extension',
        rayBody: 'From any app, open Arcline favorites and tabs, and search them too.',
      };
  return `<!doctype html><html lang="${ja ? 'ja' : 'en'}"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    body { margin: 0; height: 100vh; display: grid; place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Hiragino Sans", sans-serif;
      background: linear-gradient(165deg, #f7e7a8 0%, #d7f6ff 42%, #efe4ff 100%); color: #1c1a17; }
    main { width: 1080px; }
    h1 { margin: 0 0 28px; font-size: 56px; letter-spacing: -.04em; line-height: 1.05; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    article { background: rgba(255,255,255,.82); border: 1px solid rgba(255,255,255,.95);
      border-radius: 28px; padding: 28px; min-height: 300px;
      box-shadow: 0 18px 50px rgba(60, 40, 20, .08); }
    .icons { display: flex; gap: 10px; margin-bottom: 18px; }
    .icons img, .ray img { width: 52px; height: 52px; border-radius: 14px; object-fit: cover; background: white; }
    h2 { margin: 0 0 10px; font-size: 26px; letter-spacing: -.03em; }
    p { margin: 0; font-size: 18px; line-height: 1.55; color: #2c2926; }
  </style></head><body><main>
    <h1>${copy.title}</h1>
    <div class="row">
      <article>
        <div class="icons">
          <img src="${icons.claude}" alt="Claude">
          <img src="${icons.codex}" alt="Codex">
          <img src="${icons.anti}" alt="Antigravity">
        </div>
        <h2>${copy.aiTitle}</h2>
        <p>${copy.aiBody}</p>
      </article>
      <article>
        <div class="icons ray"><img src="${icons.raycast}" alt="Raycast"></div>
        <h2>${copy.rayTitle}</h2>
        <p>${copy.rayBody}</p>
      </article>
    </div>
  </main></body></html>`;
}

function captionsFor(lang) {
  if (lang === 'ja') {
    return {
      'arcline-overlay.png': 'サイドバー',
      'arcline-command-bar.png': 'ページの上に開く',
      'arcline-gradient.png': 'Space ごとに色を変える',
      'arcline-theme-studio.png': 'グラデーションを編集',
      'arcline-settings.png': 'ショートカット',
      'arcline-context-menu.png': 'タブを別の Space へ',
    };
  }
  return {
    'arcline-overlay.png': 'Sidebar',
    'arcline-command-bar.png': 'Opens over the page',
    'arcline-gradient.png': 'A color for each Space',
    'arcline-theme-studio.png': 'Edit the gradient',
    'arcline-settings.png': 'Shortcuts',
    'arcline-context-menu.png': 'Move a tab to another Space',
  };
}

async function stampCaption(context, filePath, caption) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const src = `data:image/png;base64,${readFileSync(filePath).toString('base64')}`;
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 1280px; height: 800px; overflow: hidden; background: #111; }
    img { width: 1280px; height: 800px; object-fit: cover; display: block; }
    p { position: absolute; right: 22px; bottom: 20px; margin: 0; padding: 8px 14px;
      border-radius: 999px; background: rgba(22, 20, 18, .82); color: white;
      font: 600 18px/1 -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif;
      letter-spacing: -.02em; }
  </style></head><body><img src="${src}"><p>${caption.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</p></body></html>`, {
    waitUntil: 'load',
  });
  await page.waitForFunction(() => {
    const img = document.querySelector('img');
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });
  await page.screenshot({ path: filePath });
  await page.close();
}

function labelsFor(lang) {
  if (lang === 'ja') {
    return {
      openSettings: '設定・アーカイブ・Arcインポート',
      importTab: 'Arc移行 / 出力',
      importRun: 'インポート実行',
      moveToSpace: '他の Space へ移動',
      editTheme: 'テーマカラーを編集',
      close: '閉じる',
      shortcuts: 'ショートカット',
      fresh: 'いいえ、新しく始める',
    };
  }
  return {
    openSettings: 'Settings, archive & Arc import',
    importTab: 'Arc Import / Export',
    importRun: 'Run import',
    moveToSpace: 'Move to another Space',
    editTheme: 'Edit theme color',
    close: 'Close',
    shortcuts: 'Shortcuts',
    fresh: 'No, start fresh',
  };
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function sceneHtml(scene, copy) {
  const title = escapeHtml(scene.title);
  if (scene.kind === 'study') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { margin: 0; min-height: 100vh; background: #16181d; color: #f4f1ea;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
          padding: 64px 72px 64px 420px; }
        p { color: #b7b1a6; font-size: 16px; max-width: 460px; }
        .swatches { display: flex; gap: 16px; margin-top: 28px; }
        .swatches i { width: 92px; height: 132px; border-radius: 18px; display: block; }
      </style></head><body>
      <h1 style="font-size:42px;letter-spacing:-.03em;margin:0 0 12px;max-width:560px">${title}</h1>
      <p>${escapeHtml(copy.studyLead)}</p>
      <div class="swatches">
        <i style="background:#2a2c31"></i><i style="background:#6fbf9a"></i>
        <i style="background:#3c6ea5"></i><i style="background:#e7e1d6"></i>
      </div></body></html>`;
  }
  if (scene.kind === 'issue') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body { margin: 0; min-height: 100vh; background: #f6f7f9; color: #1c1e21;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
          padding: 72px 80px 72px 430px; }
        .id { color: #6b7280; font-size: 13px; letter-spacing: .04em; }
        h1 { font-size: 34px; letter-spacing: -.03em; max-width: 640px; margin: 8px 0 16px; }
        p { font-size: 17px; line-height: 1.6; max-width: 560px; color: #3f4450; }
      </style></head><body>
      <div class="id">ORB-214 · Orbit</div>
      <h1>${title}</h1>
      <p>${escapeHtml(copy.issueLead)}</p>
      </body></html>`;
  }
  const items = copy.noteItems.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
    <style>
      body { margin: 0; min-height: 100vh; background: #f7f5f1; color: #1d1b18;
        font-family: "Iowan Old Style", Palatino, "Times New Roman", serif;
        padding: 76px 88px 76px 430px; }
      .kicker { font-family: -apple-system, BlinkMacSystemFont, sans-serif;
        font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #8a8175; }
      h1 { font-size: 46px; line-height: 1.12; letter-spacing: -.03em; max-width: 640px; margin: 14px 0 18px; }
      p { font-size: 19px; line-height: 1.55; max-width: 560px; }
      ul { padding-left: 18px; font-size: 18px; line-height: 1.7; }
    </style></head><body>
    <div class="kicker">${escapeHtml(copy.noteKicker)}</div>
    <h1>${title}</h1>
    <p>${escapeHtml(copy.noteLead)}</p>
    <ul>${items}</ul>
    </body></html>`;
}

async function captureLocale(lang, outDir, cwsDir) {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(cwsDir, { recursive: true });

  const labels = labelsFor(lang);
  const copy = copyFor(lang);
  const scenes = scenesFor(copy);
  const profileDir = mkdtempSync(join(tmpdir(), `arcline-shots-${lang}-`));
  const useBrave = existsSync(MAC_BRAVE);

  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath: useBrave ? MAC_BRAVE : undefined,
    channel: useBrave ? undefined : 'chromium',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    args: [
      '--headless=new',
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      ...(useBrave
        ? ['--disable-brave-update', '--disable-features=BraveRewards,BraveWallet,BraveNews,BraveVPN']
        : []),
    ],
  });

  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    const extensionId = new URL(worker.url()).host;

    await worker.evaluate(async (targetLang) => {
      await chrome.storage.local.set({
        'arcline:onboardingSeen': true,
        'arcline:settings': {
          theme: 'dark',
          language: targetLang,
          searchEngine: 'google',
          showTopBar: false,
          showOpenInCollapsedFolders: true,
          autoArchiveHours: 24,
          edgeHoverEnabled: true,
          edgeTriggerWidthPx: 6,
          edgeOpenDelayMs: 40,
          edgeCloseDelayMs: 400,
          overlayWidthPx: 292,
          swipeToSwitchSpace: true,
          openEmptySpacePage: false,
        },
      });
      const existing = await chrome.tabs.query({});
      const onb = existing.filter((t) => t.id !== undefined && t.url?.includes('/onboarding.html')).map((t) => t.id);
      if (onb.length > 0) await chrome.tabs.remove(onb).catch(() => undefined);
    }, lang);

    const warmup = await context.newPage();
    for (const url of FAVICON_WARMUP) {
      await warmup.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => undefined);
      await warmup.waitForTimeout(700);
    }
    await warmup.close();

    // Seed a lived-in sidebar via the same Arc import a person would run.
    const winId = await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id ?? 1);
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 320, height: 800 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?windowId=${winId}`);
    await panel.locator('[data-arcline-ready="true"]').waitFor({ state: 'visible' });
    await panel.getByRole('button', { name: labels.openSettings }).click();
    await panel.getByRole('button', { name: labels.importTab }).click();
    await panel.locator('input[type="file"]').setInputFiles({
      name: 'StorableSidebar.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(demoSidebar(copy)), 'utf-8'),
    });
    await panel.getByRole('button', { name: labels.importRun }).click();
    await panel.getByRole('button', { name: `Space: ${copy.work}` }).click();
    await panel.getByText(copy.folder).click();
    await panel.close();

    const sites = {
      repo: 'https://github.com/yama662607/Arcline',
      wiki:
        lang === 'ja'
          ? 'https://ja.wikipedia.org/wiki/P%E2%89%A0NP%E5%95%8F%E9%A1%8C'
          : 'https://en.wikipedia.org/wiki/P_versus_NP_problem',
      apple: 'https://www.apple.com/',
      docs: 'https://nodejs.org/',
    };
    const pages = {};
    for (const [name, url] of Object.entries(sites)) {
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => undefined);
      await dismissBanners(tab);
      pages[name] = tab;
    }

    async function openSidebar(target) {
      await target.bringToFront();
      await target.mouse.move(720, 280);
      await target.waitForTimeout(250);
      await target.mouse.move(2, 360);
      const frame = target.frameLocator('#arcline-overlay-host iframe');
      await frame.locator('[data-arcline-ready="true"]').waitFor({ state: 'visible', timeout: 15_000 });
      await target.waitForTimeout(400);
      return frame;
    }

    // Sidebar mode, over the Arcline repository. Amazon showed a postal code in the header.
    const repoFrame = await openSidebar(pages.repo);
    await pages.repo.screenshot({ path: join(outDir, 'arcline-overlay.png') });

    // Context menu, over Wikipedia. Not the same page as the sidebar shot.
    const wikiFrame = await openSidebar(pages.wiki);
    const tabBtn = wikiFrame.locator('button').filter({ hasText: copy.noteTitle }).first();
    await tabBtn.click({ button: 'right', position: { x: 24, y: 12 } });
    await wikiFrame.getByRole('menuitem', { name: labels.moveToSpace }).hover();
    await pages.wiki.waitForTimeout(240);
    await pages.wiki.screenshot({ path: join(outDir, 'arcline-context-menu.png') });
    await pages.wiki.keyboard.press('Escape');
    await pages.wiki.waitForTimeout(180);

    // Gradient sidebar, over the Node.js site. YouTube's signed-out page only said "Get started".
    const docsFrame = await openSidebar(pages.docs);
    await docsFrame.getByRole('button', { name: `Space: ${copy.design}` }).click();
    await pages.docs.waitForTimeout(2000);
    await pages.docs.screenshot({ path: join(outDir, 'arcline-gradient.png') });
    await docsFrame
      .getByRole('button', { name: `Space: ${copy.reading}`, exact: true })
      .evaluate((el) => el.click());
    await docsFrame.locator(`[data-active-space="${copy.reading}"]`).waitFor();
    await pages.docs.waitForTimeout(2000);
    // A real click's mouseup lands on the backdrop after the window expands and closes the dialog.
    await docsFrame.getByRole('button', { name: labels.openSettings }).evaluate((el) => el.click());
    await docsFrame.getByRole('button', { name: labels.shortcuts }).click();
    await pages.docs.waitForTimeout(260);
    await pages.docs.screenshot({ path: join(outDir, 'arcline-settings.png') });
    await docsFrame.getByRole('button', { name: labels.close }).click();
    await pages.docs.waitForTimeout(200);

    // Theme editor, over Apple.
    const appleFrame = await openSidebar(pages.apple);
    await appleFrame.getByRole('button', { name: `Space: ${copy.design}` }).click();
    await pages.apple.waitForTimeout(400);
    await appleFrame.getByRole('button', { name: labels.editTheme }).click();
    await pages.apple.waitForTimeout(320);
    await pages.apple.screenshot({ path: join(outDir, 'arcline-theme-studio.png') });
    await appleFrame.getByRole('button', { name: labels.close }).click();
    await pages.apple.waitForTimeout(200);

    // Command Bar window, over Wikipedia. ChatGPT's logged-out page is a blank white screen.
    await pages.wiki.bringToFront();
    await pages.wiki.mouse.move(900, 240);
    await pages.wiki.waitForTimeout(500);
    const wikiTabId = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url?.includes('wikipedia.org/wiki/'))?.id;
    });
    await worker.evaluate(async (tabId) => {
      if (tabId !== undefined) await chrome.tabs.sendMessage(tabId, { arclineCommandBar: 'open' });
    }, wikiTabId);
    await pages.wiki.locator('#arcline-overlay-host iframe[title="Arcline Command Bar"]').waitFor({
      state: 'visible',
      timeout: 15_000,
    });
    await pages.wiki.waitForTimeout(500);
    await pages.wiki.screenshot({ path: join(outDir, 'arcline-command-bar.png') });

    // A poster made for the store, not a crop of the in-app guide.
    const poster = await context.newPage();
    await poster.setViewportSize({ width: 1280, height: 800 });
    const icons = {
      claude: await iconData('claude.ai'),
      codex: await iconData('openai.com'),
      anti: await iconData('antigravity.google'),
      raycast: await iconData('raycast.com'),
    };
    await poster.setContent(toolsPoster(lang, icons), { waitUntil: 'load' });
    await poster.screenshot({ path: join(outDir, 'arcline-tools.png') });
    await poster.close();

    const captions = captionsFor(lang);
    for (const [file, caption] of Object.entries(captions)) {
      await stampCaption(context, join(outDir, file), caption);
    }
    for (const file of [
      'arcline-overlay.png',
      'arcline-command-bar.png',
      'arcline-settings.png',
      'arcline-context-menu.png',
      'arcline-theme-studio.png',
      'arcline-gradient.png',
      'arcline-tools.png',
    ]) {
      execFileSync('sips', ['-z', '800', '1280', join(outDir, file), '--out', join(cwsDir, file)]);
    }

    console.log(`Captured 6 Retina + 6 CWS (1280x800) screenshots [${lang}] -> ${outDir}`);
  } finally {
    await context.close().catch(() => undefined);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

async function main() {
  if (!existsSync(join(DIST_DIR, 'manifest.json'))) {
    throw new Error('Build dist first with just build');
  }
  const only = process.env.SHOT_LANG;
  if (only !== 'ja') await captureLocale('en', BASE_OUT_DIR, CWS_EN_DIR);
  if (only !== 'en') await captureLocale('ja', join(BASE_OUT_DIR, 'ja'), CWS_JA_DIR);
}

await main();
