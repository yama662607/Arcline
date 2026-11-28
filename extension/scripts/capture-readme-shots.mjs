import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
  ['GitHub', 'https://github.com/'],
  ['Linear', 'https://linear.app/'],
  ['Figma', 'https://www.figma.com/'],
  ['Notion', 'https://www.notion.so/'],
  ['YouTube', 'https://www.youtube.com/'],
  ['Gmail', 'https://mail.google.com/'],
  ['Calendar', 'https://calendar.google.com/'],
  ['arXiv', 'https://arxiv.org/'],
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
      noteTitle: '金曜のレビューで見せるもの',
      noteKicker: 'orbit · メモ',
      noteLead: '新しい Space の空の状態、コマンドバー、緑のデザイン用テーマ。この3つを先に通す。',
      noteItems: ['空の Space でも迷わない', 'タブと履歴を同じ場所から開く', 'デザインの Space は少し緑'],
      issueTitle: 'ORB-214 新しい Space の空の状態',
      issueLead: 'はじめて開いた Space に、ピンとフォルダの置き場所がまだない。',
      studyTitle: '春のパレット',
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
    noteTitle: 'What we show at Friday’s review',
    noteKicker: 'orbit · notes',
    noteLead:
      'Walk through the empty Space, the command bar, and the green Design theme. Those three, first.',
    noteItems: ['An empty Space still feels finished', 'Tabs and history, one place', 'Design picks up a little green'],
    issueTitle: 'ORB-214 Empty state for a new Space',
    issueLead: 'A Space you just created has nowhere obvious to put the first pin.',
    studyTitle: 'Spring palette',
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
      url: 'https://github.com/orbit-labs/sidebar/pull/128',
      title: copy.noteTitle,
      kind: 'note',
    },
    issue: {
      url: 'https://linear.app/orbit/issue/ORB-214',
      title: copy.issueTitle,
      kind: 'issue',
    },
    study: {
      url: 'https://www.figma.com/design/orbit-sidebar-color',
      title: copy.studyTitle,
      kind: 'study',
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
                windowTheme: {
                  primaryColorPalette: { midTone: { red: 0.16, green: 0.17, blue: 0.2 } },
                },
              },
            },
            'space-design',
            {
              id: 'space-design',
              title: copy.design,
              containerIDs: ['pinned', 'pinned-design', 'unpinned', 'unpinned-design'],
              customInfo: {
                iconType: { icon: 'sparkles' },
                windowTheme: {
                  primaryColorPalette: { midTone: { red: 0.45, green: 0.72, blue: 0.58 } },
                },
              },
            },
            'space-reading',
            {
              id: 'space-reading',
              title: copy.reading,
              containerIDs: ['pinned', 'pinned-reading', 'unpinned', 'unpinned-reading'],
              customInfo: {
                iconType: { icon: 'book' },
                windowTheme: {
                  primaryColorPalette: { midTone: { red: 0.32, green: 0.46, blue: 0.74 } },
                },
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

    await context.route(scenes.note.url, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: sceneHtml(scenes.note, copy) }),
    );
    await context.route(scenes.issue.url, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: sceneHtml(scenes.issue, copy) }),
    );
    await context.route(scenes.study.url, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: sceneHtml(scenes.study, copy) }),
    );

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

    const issue = await context.newPage();
    await issue.goto(scenes.issue.url, { waitUntil: 'domcontentloaded' });
    const study = await context.newPage();
    await study.goto(scenes.study.url, { waitUntil: 'domcontentloaded' });
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(scenes.note.url, { waitUntil: 'domcontentloaded' });

    // Hover left edge to open floating overlay
    await page.waitForTimeout(300);
    await page.mouse.move(2, 340);
    const frame = page.frameLocator('#arcline-overlay-host iframe');
    await frame.locator('[data-arcline-ready="true"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(420);

    // 1. Sidebar beside a note someone is actually writing.
    await page.screenshot({ path: join(outDir, 'arcline-overlay.png') });

    // 2. Context menu on that note, with the person's other Spaces.
    const tabBtn = frame.getByRole('button', { name: new RegExp(copy.noteTitle, 'i') }).first();
    await tabBtn.click({ button: 'right', position: { x: 170, y: 14 } });
    await frame.getByRole('menuitem', { name: labels.moveToSpace }).hover();
    await page.waitForTimeout(240);
    await page.screenshot({ path: join(outDir, 'arcline-context-menu.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(180);

    // 3. The Design space, with its own color, and the theme editor open.
    await frame.getByRole('button', { name: `Space: ${copy.design}` }).click();
    await page.waitForTimeout(2000);
    await frame.getByRole('button', { name: labels.editTheme }).click();
    await page.waitForTimeout(320);
    await page.screenshot({ path: join(outDir, 'arcline-theme-studio.png') });
    await frame.getByRole('button', { name: labels.close }).click();
    await page.waitForTimeout(220);

    // 4. Shortcuts, the thing people try the same day.
    await frame.getByRole('button', { name: `Space: ${copy.work}` }).click();
    await page.waitForTimeout(220);
    await frame.getByRole('button', { name: labels.openSettings }).click();
    await frame.getByRole('button', { name: labels.shortcuts, exact: true }).click();
    await page.waitForTimeout(260);
    await page.screenshot({ path: join(outDir, 'arcline-settings.png') });

    // 5. Arc-style Unified Command Bar & New Tab page (clean floating card on Space gradient backdrop)
    const cmdPage = await context.newPage();
    await cmdPage.setViewportSize({ width: 1280, height: 800 });
    await cmdPage.goto(`chrome-extension://${extensionId}/empty-space.html?commandBar=1`);
    await cmdPage.locator('[data-arcline-command-bar="true"]').waitFor({ state: 'visible' });
    await cmdPage.locator('[data-command-item-kind]').first().waitFor({ state: 'visible' });
    await cmdPage.waitForTimeout(400);
    await cmdPage.screenshot({ path: join(outDir, 'arcline-command-bar.png') });
    await cmdPage.close();

    // 6. Interactive 4-step Onboarding Start Guide
    const onbPage = await context.newPage();
    await onbPage.setViewportSize({ width: 1280, height: 800 });
    await onbPage.goto(`chrome-extension://${extensionId}/onboarding.html`);
    await onbPage.locator('[data-testid="onboarding-choice-fresh"]').waitFor({ state: 'visible' });
    await onbPage.waitForTimeout(250);
    await onbPage.screenshot({ path: join(outDir, 'arcline-onboarding.png') });
    await onbPage.close();

    // Generate exact 1280x800 Chrome Web Store PNGs for upload
    for (const file of [
      'arcline-overlay.png',
      'arcline-command-bar.png',
      'arcline-settings.png',
      'arcline-context-menu.png',
      'arcline-theme-studio.png',
      'arcline-onboarding.png',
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
  await captureLocale('en', BASE_OUT_DIR, CWS_EN_DIR);
  await captureLocale('ja', join(BASE_OUT_DIR, 'ja'), CWS_JA_DIR);
}

await main();
