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

// Public pages that serve their icon without signing in; others show a grey globe in the tiles.
// Each URL is the one the site redirects to, so the icon cache has it.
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
// Every address the sidebar draws an icon for without a tab of its own: see warmFavicons.
const FAVICON_WARMUP = [
  ...FAVORITES.map(([, url]) => url),
  'https://developer.chrome.com/',
  'https://developer.chrome.com/docs/extensions/reference/api/sidePanel',
  'https://oklch.com/',
  'https://are.na/',
  'https://arxiv.org/',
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
function arcGradient(
  hexes,
  { appearance = 'light', intensity = 56, grain = 0, harmony = 'analogous' } = {},
) {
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
  const selectors = [
    '#sp-cc-accept',
    'button:has-text("Accept")',
    'button:has-text("Agree")',
    'button:has-text("同意")',
    'button:has-text("承諾")',
  ];
  for (const sel of selectors) {
    const button = page.locator(sel).first();
    if (await button.isVisible().catch(() => false)) {
      await button.click({ timeout: 1000 }).catch(() => undefined);
    }
  }
}

// Google's icon service answers with its plain G for these.
const ICON_URLS = {
  'mail.google.com': 'https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico',
  'calendar.google.com':
    'https://calendar.google.com/googlecalendar/images/favicons_2020q4/calendar_31.ico',
};

async function iconData(domain) {
  const res = await fetch(
    ICON_URLS[domain] ?? `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
  );
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${res.headers.get('content-type')};base64,${buf.toString('base64')}`;
}

/**
 * Puts each site's icon in the browser's icon cache by visiting its address. The visit is answered
 * here with a blank page carrying the real icon: the live site often gives a headless, signed-out
 * browser something else (a bot check, a sign-in page), and the sidebar then shows a gray globe.
 */
async function warmFavicons(context) {
  const page = await context.newPage();
  for (const url of FAVICON_WARMUP) {
    const icon = await iconData(new URL(url).hostname);
    await page.route(url, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><link rel="icon" href="${icon}">`,
      }),
    );
    await page.goto(url);
    await page.waitForTimeout(500);
    await page.unroute(url);
  }
  await page.close();
}

const PROMO_COPY = {
  en: {
    headline: 'Miss Arc? Us too.',
    headlineSize: 27,
    sidebar: 'Floating Tabs',
    command: 'Command Bar',
    switcher: 'Tab Switcher',
  },
  ja: {
    headline: 'Arcの機能をあなたのブラウザで',
    headlineSize: 22,
    sidebar: 'サイドバー',
    command: 'コマンドバー',
    switcher: 'タブスイッチャー',
  },
};

/**
 * The small promo tile. The store takes one for every language, so the English one is uploaded;
 * the Japanese one is for use elsewhere. Each crop is [x, y, width, height] of a 2560x1600
 * capture. The sidebar crop is the whole sidebar, so it keeps its real proportions.
 * Each name sits just above its own picture and covers none of it.
 */
function smallPromoPoster(lang, overlaySrc, cmdSrc, switcherSrc) {
  const copy = PROMO_COPY[lang];
  const shot = (name, src, [x, y, cropW, cropH], left, top, width) => {
    const scale = width / cropW;
    return `<div class="shot ${name}" style="left:${left}px;top:${top}px;width:${width}px;height:${cropH * scale}px">
      <img src="${src}" alt="" style="transform:translate(${-x * scale}px,${-y * scale}px) scale(${scale})"></div>`;
  };
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; }
    body {
      position: relative;
      font-family: "SF Pro Display", -apple-system, BlinkMacSystemFont, "Hiragino Sans", sans-serif;
      font-feature-settings: "palt" 1;
      background:
        radial-gradient(circle at 10% 12%, rgba(255, 224, 102, 0.84), transparent 52%),
        radial-gradient(circle at 92% 18%, rgba(58, 198, 240, 0.68), transparent 54%),
        radial-gradient(circle at 72% 94%, rgba(145, 98, 240, 0.62), transparent 58%),
        linear-gradient(150deg, #fae9a6 0%, #d4f3ff 48%, #e6d7ff 100%);
      color: #141316;
    }
    h1 {
      position: absolute; left: 12px; top: 8px; margin: 0;
      font-size: ${copy.headlineSize}px; line-height: 30px; font-weight: 900;
      letter-spacing: -.03em; white-space: nowrap;
    }
    .shot {
      position: absolute; overflow: hidden; border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, .75);
      box-shadow: 0 10px 24px rgba(20, 18, 42, .3), 0 2px 8px rgba(20, 18, 42, .14);
    }
    .shot.sidebar { border-radius: 6px; }
    .shot img { display: block; width: 2560px; height: 1600px; transform-origin: left top; }
    .name {
      position: absolute; margin: 0; font-size: 13px; line-height: 16px; font-weight: 800;
      white-space: nowrap;
    }
    .name.sidebar { transform: translateX(-50%); }
  </style></head><body>
    <h1>${copy.headline}</h1>
    <p class="name" style="left:13px;top:43px">${copy.command}</p>
    ${shot('command', cmdSrc, [580, 384, 1398, 434], 12, 61, 316)}
    <p class="name" style="left:13px;top:169px">${copy.switcher}</p>
    ${shot('switcher', switcherSrc, [342, 160, 1406, 372], 12, 187, 316)}
    <p class="name sidebar" style="left:390px;top:43px">${copy.sidebar}</p>
    ${shot('sidebar', overlaySrc, [12, 12, 583, 1575], 351, 61, 77)}
  </body></html>`;
}

function heroPoster(lang, overlaySrc, iconSrc) {
  const ja = lang === 'ja';
  const copy = ja
    ? {
        line1: 'アカウントはない。',
        line2: 'このパソコンの中だけ。',
        sub: 'Brave と Chrome の縦サイドバー',
      }
    : {
        line1: 'No account.',
        line2: 'Stays on this computer.',
        sub: 'A vertical sidebar for Brave and Chrome',
      };
  return `<!doctype html><html lang="${ja ? 'ja' : 'en'}"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 1280px; height: 800px; overflow: hidden; }
    body {
      position: relative;
      display: grid;
      grid-template-columns: 1.18fr 0.82fr;
      align-items: center;
      padding: 64px 72px;
      gap: 44px;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Hiragino Sans", sans-serif;
      background:
        radial-gradient(circle at 12% 16%, rgba(255, 224, 102, 0.72), transparent 48%),
        radial-gradient(circle at 86% 24%, rgba(62, 198, 238, 0.56), transparent 52%),
        radial-gradient(circle at 72% 88%, rgba(149, 102, 238, 0.52), transparent 54%),
        linear-gradient(155deg, #f9ebb2 0%, #d8f4ff 48%, #e9dcff 100%);
      color: #161412;
    }
    .copy { display: flex; flex-direction: column; gap: 24px; z-index: 2; }
    .brand {
      display: inline-flex; align-items: center; gap: 12px; align-self: flex-start;
      padding: 8px 18px 8px 10px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.92);
      box-shadow: 0 10px 28px rgba(40, 30, 20, 0.08);
      font-size: 20px; font-weight: 700; letter-spacing: -.02em;
    }
    .brand img { width: 32px; height: 32px; border-radius: 8px; display: block; }
    h1 {
      margin: 0;
      font-size: ${ja ? '74px' : '86px'};
      font-weight: 800;
      letter-spacing: -.045em;
      line-height: 1.06;
    }
    p {
      margin: 0;
      font-size: 24px;
      font-weight: 500;
      letter-spacing: -.02em;
      color: rgba(22, 20, 18, 0.76);
    }
    .preview-wrap {
      position: relative;
      height: 672px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .shot-card {
      width: 440px;
      height: 650px;
      border-radius: 26px;
      overflow: hidden;
      background: #18181b;
      border: 1.5px solid rgba(255, 255, 255, 0.85);
      box-shadow:
        0 32px 80px rgba(28, 22, 48, 0.24),
        0 6px 18px rgba(28, 22, 48, 0.12);
    }
    .shot-card img {
      width: 1280px;
      height: 800px;
      object-fit: cover;
      object-position: left top;
      transform: scale(0.84);
      transform-origin: left top;
      display: block;
    }
  </style></head><body>
    <section class="copy">
      <div class="brand"><img src="${iconSrc}" alt=""><span>Arcline</span></div>
      <h1>${copy.line1}<br>${copy.line2}</h1>
      <p>${copy.sub}</p>
    </section>
    <div class="preview-wrap">
      <div class="shot-card"><img src="${overlaySrc}" alt=""></div>
    </div>
  </body></html>`;
}

function toolsPoster(lang, icons) {
  const ja = lang === 'ja';
  const copy = ja
    ? {
        title: 'ツール',
        aiTitle: 'Agent Skill',
        aiBody: 'Claude Code や Codex から、Space、お気に入り、ピンを編集できます。',
        rayTitle: 'Raycast 拡張',
        rayBody: 'Raycast から、タブを切り替え、お気に入りを開き、検索できます。',
      }
    : {
        title: 'Tools',
        aiTitle: 'Agent Skill',
        aiBody: 'Claude Code and Codex can edit Spaces, favorites, and pins.',
        rayTitle: 'Raycast extension',
        rayBody: 'Switch tabs, open favorites, and search from Raycast.',
      };
  return `<!doctype html><html lang="${ja ? 'ja' : 'en'}"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    body { margin: 0; height: 100vh; display: grid; place-items: center;
      font-family: "SF Pro Display", -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif;
      font-feature-settings: "palt" 1;
      background:
        radial-gradient(circle at 12% 16%, rgba(255, 224, 102, 0.72), transparent 50%),
        radial-gradient(circle at 86% 24%, rgba(62, 198, 238, 0.56), transparent 52%),
        radial-gradient(circle at 72% 88%, rgba(149, 102, 238, 0.52), transparent 54%),
        linear-gradient(155deg, #f9ebb2 0%, #d8f4ff 48%, #e9dcff 100%);
      color: #161412; }
    main { width: 1080px; }
    h1 { margin: 0 0 28px; font-size: 58px; font-weight: 800; letter-spacing: -.04em; line-height: 1.05; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
    article { background: rgba(255,255,255,.84); border: 1px solid rgba(255,255,255,.96);
      border-radius: 28px; padding: 30px; min-height: 310px;
      box-shadow: 0 20px 54px rgba(40, 30, 50, .10); }
    .icons { display: flex; gap: 10px; margin-bottom: 18px; }
    .icons img, .ray img { width: 52px; height: 52px; border-radius: 14px; object-fit: cover; background: white; }
    h2 { margin: 0 0 10px; font-size: 27px; font-weight: 800; letter-spacing: -.03em; }
    p { margin: 0; font-size: 18.5px; line-height: 1.6; color: #2c2926; }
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

function calloutsFor(lang) {
  if (lang === 'ja') {
    return {
      'arcline-overlay.png': {
        kicker: 'FLOATING × DOCKED · ⌃G',
        label: '左端で出す。⌃G で固定。',
        accent: '#7cd4ff',
        labelX: 382,
        labelY: 56,
        fromX: 382,
        fromY: 104,
        ctrlX: 340,
        ctrlY: 120,
        toX: 308,
        toY: 162,
      },
      'arcline-tab-switcher.png': {
        kicker: '⌃Q TAB SWITCHER',
        label: '目的のタブに直感的に移動。',
        accent: '#a99bff',
        labelX: 846,
        labelY: 12,
        fromX: 900,
        fromY: 82,
        ctrlX: 880,
        ctrlY: 120,
        toX: 846,
        toY: 166,
      },
      'arcline-command-bar.png': {
        kicker: '⌘T COMMAND BAR',
        label: 'Web、タブ、ピン、履歴を検索。',
        accent: '#ffd479',
        labelX: 742,
        labelY: 58,
        fromX: 842,
        fromY: 132,
        ctrlX: 816,
        ctrlY: 168,
        toX: 780,
        toY: 204,
      },
      'arcline-theme-studio.png': {
        kicker: 'SPACE THEME STUDIO',
        label: 'Space ごとに色を持てる。',
        accent: '#ff9ec2',
        labelX: 758,
        labelY: 96,
        fromX: 758,
        fromY: 146,
        ctrlX: 726,
        ctrlY: 186,
        toX: 696,
        toY: 236,
      },
      'arcline-arc-import.png': {
        kicker: 'ARC IMPORT',
        label: 'Arc のサイドバーを読み込む。',
        accent: '#8df0c4',
        labelX: 848,
        labelY: 118,
        fromX: 880,
        fromY: 188,
        ctrlX: 858,
        ctrlY: 230,
        toX: 822,
        toY: 266,
      },
    };
  }
  return {
    'arcline-overlay.png': {
      kicker: 'FLOATING × DOCKED · ⌃G',
      label: 'Hover to float. Dock with ⌃G.',
      accent: '#7cd4ff',
      labelX: 382,
      labelY: 56,
      fromX: 382,
      fromY: 104,
      ctrlX: 340,
      ctrlY: 120,
      toX: 308,
      toY: 162,
    },
    'arcline-tab-switcher.png': {
      kicker: '⌃Q TAB SWITCHER',
      label: 'Get to the tab you want, at a glance.',
      accent: '#a99bff',
      labelX: 820,
      labelY: 12,
      fromX: 900,
      fromY: 82,
      ctrlX: 880,
      ctrlY: 120,
      toX: 846,
      toY: 166,
    },
    'arcline-command-bar.png': {
      kicker: '⌘T COMMAND BAR',
      label: 'Search web, tabs, pins & history.',
      accent: '#ffd479',
      labelX: 764,
      labelY: 58,
      fromX: 842,
      fromY: 132,
      ctrlX: 816,
      ctrlY: 168,
      toX: 780,
      toY: 204,
    },
    'arcline-theme-studio.png': {
      kicker: 'SPACE THEME STUDIO',
      label: 'Each Space keeps its own colors.',
      accent: '#ff9ec2',
      labelX: 758,
      labelY: 96,
      fromX: 758,
      fromY: 146,
      ctrlX: 726,
      ctrlY: 186,
      toX: 696,
      toY: 236,
    },
    'arcline-arc-import.png': {
      kicker: 'ARC IMPORT',
      label: 'Import an Arc sidebar.',
      accent: '#8df0c4',
      labelX: 848,
      labelY: 118,
      fromX: 880,
      fromY: 188,
      ctrlX: 858,
      ctrlY: 230,
      toX: 822,
      toY: 266,
    },
  };
}

async function stampCallout(context, filePath, callout) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const src = `data:image/png;base64,${readFileSync(filePath).toString('base64')}`;
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 1280px; height: 800px; overflow: hidden; background: #111; }
      img { width: 1280px; height: 800px; object-fit: cover; display: block; }
      svg { position: absolute; inset: 0; width: 1280px; height: 800px; pointer-events: none; overflow: visible; }
      .callout {
        position: absolute;
        left: ${callout.labelX}px;
        top: ${callout.labelY}px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 13px 20px 14px;
        border-radius: 16px;
        background: linear-gradient(180deg, rgba(28, 30, 36, 0.88) 0%, rgba(18, 19, 24, 0.92) 100%);
        -webkit-backdrop-filter: blur(22px) saturate(1.3);
        backdrop-filter: blur(22px) saturate(1.3);
        border: 0.5px solid rgba(255, 255, 255, 0.24);
        box-shadow:
          0 20px 48px rgba(0, 0, 0, 0.34),
          0 4px 12px rgba(0, 0, 0, 0.18),
          inset 0 1px 0 rgba(255, 255, 255, 0.18);
        font-family: "SF Pro Display", -apple-system, BlinkMacSystemFont, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif;
        font-feature-settings: "palt" 1;
        white-space: nowrap;
      }
      .kicker {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: ${callout.accent};
        line-height: 1.1;
      }
      .headline {
        margin: 0;
        font-size: 21px;
        font-weight: 800;
        letter-spacing: -0.025em;
        line-height: 1.2;
        color: #f8f9fb;
      }
    </style></head><body>
      <img src="${src}">
      <svg viewBox="0 0 1280 800" fill="none">
        <defs>
          <filter id="glow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000" flood-opacity="0.42"/>
          </filter>
        </defs>
        <g filter="url(#glow)">
          <path d="M ${callout.fromX} ${callout.fromY} Q ${callout.ctrlX} ${callout.ctrlY} ${callout.toX} ${callout.toY}"
            stroke="rgba(18, 19, 24, 0.58)" stroke-width="5" stroke-linecap="round" />
          <path d="M ${callout.fromX} ${callout.fromY} Q ${callout.ctrlX} ${callout.ctrlY} ${callout.toX} ${callout.toY}"
            stroke="${callout.accent}" stroke-width="2.2" stroke-linecap="round" />
          <circle cx="${callout.toX}" cy="${callout.toY}" r="11" fill="${callout.accent}" fill-opacity="0.24" />
          <circle cx="${callout.toX}" cy="${callout.toY}" r="5.5" fill="#18191e" stroke="${callout.accent}" stroke-width="2.2" />
        </g>
      </svg>
      <div class="callout">
        <span class="kicker">${escapeHtml(callout.kicker)}</span>
        <p class="headline">${escapeHtml(callout.label)}</p>
      </div>
    </body></html>`,
    { waitUntil: 'load' },
  );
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
      importTab: 'Arc',
      importRun: '読み込む',
      moveToSpace: '他の Space へ移動',
      editTheme: 'テーマカラーを編集',
      close: '閉じる',
      shortcuts: 'ショートカット',
      fresh: '空の状態から始める',
    };
  }
  return {
    openSettings: 'Settings, archive & Arc import',
    importTab: 'Arc',
    importRun: 'Import',
    moveToSpace: 'Move to another Space',
    editTheme: 'Edit theme color',
    close: 'Close',
    shortcuts: 'Shortcuts',
    fresh: 'No, start fresh',
  };
}

function escapeHtml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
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

const SCALE = Number(process.env.SHOT_SCALE ?? 2);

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
    // Drawn at 2x, then halved to the store's 1280x800: sharper text and page pictures than a 1x
    // capture. The browser needs the scale too: with Playwright's alone, Arcline's out-of-process
    // frames were drawn at 1x inside a 2x page, a quarter of their box.
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: SCALE,
    args: [
      '--headless=new',
      `--force-device-scale-factor=${SCALE}`,
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      ...(useBrave
        ? [
            '--disable-brave-update',
            '--disable-features=BraveRewards,BraveWallet,BraveNews,BraveVPN',
          ]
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
      const onb = existing
        .filter((t) => t.id !== undefined && t.url?.includes('/onboarding.html'))
        .map((t) => t.id);
      if (onb.length > 0) await chrome.tabs.remove(onb).catch(() => undefined);
    }, lang);

    await warmFavicons(context);

    // Seed a lived-in sidebar via the same Arc import a person would run.
    const winId = await worker.evaluate(
      async () => (await chrome.windows.getLastFocused()).id ?? 1,
    );
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 320, height: 800 });
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?windowId=${winId}`);
    await panel.locator('[data-arcline-ready="true"]').waitFor({ state: 'visible' });
    await panel.getByRole('button', { name: labels.openSettings }).click();
    await panel.getByRole('button', { name: labels.importTab, exact: true }).click();
    await panel.locator('input[type="file"]').setInputFiles({
      name: 'StorableSidebar.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(demoSidebar(copy)), 'utf-8'),
    });
    await panel.getByRole('button', { name: labels.importRun, exact: true }).click();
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
      // Only for the Command Bar slide: more open tabs that answer "JavaScript".
      mdn:
        lang === 'ja'
          ? 'https://developer.mozilla.org/ja/docs/Web/JavaScript'
          : 'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
      wikijs:
        lang === 'ja'
          ? 'https://ja.wikipedia.org/wiki/JavaScript'
          : 'https://en.wikipedia.org/wiki/JavaScript',
    };
    const pages = {};
    for (const [name, url] of Object.entries(sites)) {
      const tab = await context.newPage();
      await tab.setViewportSize({ width: 1280, height: 800 });
      await tab
        .goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
        .catch(() => undefined);
      await dismissBanners(tab);
      // Wikipedia's year-end donation banner, closed as a reader would: it covers half the page
      // and would sit in every preview of it.
      if (url.includes('wikipedia.org')) {
        await tab
          .addStyleTag({
            content:
              '#siteNotice,#centralNotice,[id^="frb"],[class*="frb-"],.cn-fundraising{display:none!important}',
          })
          .catch(() => undefined);
      }
      // Apple's "choose your country" bar is in Japanese on the English slide.
      if (url.includes('apple.com')) {
        await tab.addStyleTag({ content: '#ac-localeswitcher{display:none!important}' });
      }
      // The repository's topic list reads as a keyword list, which the store has rejected before.
      // Hidden element by element: GitHub's content policy refuses an added style sheet.
      if (url.startsWith('https://github.com/')) {
        const hidden = await tab.evaluate(() => {
          const tags = document.querySelectorAll('a[href^="/topics/"]');
          for (const tag of tags) tag.style.display = 'none';
          return tags.length;
        });
        if (hidden === 0) throw new Error('the topic tags were not found on the repository page');
      }
      pages[name] = tab;
    }

    async function openSidebar(target) {
      await target.bringToFront();
      await target.mouse.move(720, 280);
      await target.waitForTimeout(250);
      await target.mouse.move(2, 360);
      const frame = target.frameLocator('#arcline-overlay-host iframe');
      await frame
        .locator('[data-arcline-ready="true"]')
        .waitFor({ state: 'visible', timeout: 15_000 });
      await target.waitForTimeout(400);
      return frame;
    }

    // Slide 1: Floating & docked sidebar + folder hover preview over the Arcline repository.
    const repoFrame = await openSidebar(pages.repo);
    // An open folder shows no preview, and the seeding left this one open: close it first.
    const folder = repoFrame.getByRole('button', { name: copy.folder });
    await folder.click();
    await pages.repo.mouse.move(200, 600, { steps: 4 });
    await pages.repo.waitForTimeout(300);
    await folder.hover();
    // Not caught: a slide without the preview must not pass unnoticed.
    await repoFrame.locator('[data-folder-peek]').waitFor({ state: 'visible', timeout: 5000 });
    await pages.repo.waitForTimeout(260);
    await pages.repo.screenshot({ path: join(outDir, 'arcline-overlay.png') });
    await pages.repo.keyboard.press('Escape');
    await pages.repo.waitForTimeout(160);

    // Context menu, over Wikipedia. Not the same page as the sidebar shot.
    // README only (not a store slide): a failure here leaves the old picture and goes on.
    const wikiFrame = await openSidebar(pages.wiki);
    try {
      const tabBtn = wikiFrame.locator('button').filter({ hasText: copy.noteTitle }).first();
      await tabBtn.click({ button: 'right', position: { x: 24, y: 12 }, timeout: 5000 });
      await wikiFrame.getByRole('menuitem', { name: labels.moveToSpace }).hover({ timeout: 5000 });
      await pages.wiki.waitForTimeout(240);
      await pages.wiki.screenshot({ path: join(outDir, 'arcline-context-menu.png') });
    } catch (err) {
      console.warn(`context menu shot skipped [${lang}]: ${String(err).split('\n')[0]}`);
    }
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
    // Slide 4: Start Guide onboarding Arc import screen with live Spaces/pins preview.
    const onbPage = await context.newPage();
    await onbPage.setViewportSize({ width: 1280, height: 800 });
    await onbPage.goto(`chrome-extension://${extensionId}/onboarding.html`);
    await onbPage.getByTestId('onboarding-choice-arc').click();
    await onbPage.getByTestId('onboarding-step-import').waitFor({ state: 'visible' });
    await onbPage.locator('input[type="file"]').setInputFiles({
      name: 'StorableSidebar.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(demoSidebar(copy)), 'utf-8'),
    });
    await onbPage.waitForTimeout(360);
    await onbPage.screenshot({ path: join(outDir, 'arcline-arc-import.png') });
    await onbPage.close();

    // Theme editor, over Apple, using the Reading (pink/orange) theme for visual variety across slides.
    const appleFrame = await openSidebar(pages.apple);
    await appleFrame
      .getByRole('button', { name: `Space: ${copy.reading}`, exact: true })
      .evaluate((el) => el.click());
    await appleFrame.locator(`[data-active-space="${copy.reading}"]`).waitFor();
    await pages.apple.waitForTimeout(2000);
    await appleFrame.getByRole('button', { name: labels.editTheme }).click();
    await pages.apple.waitForTimeout(320);
    await pages.apple.screenshot({ path: join(outDir, 'arcline-theme-studio.png') });
    // Escape closes the theme editor wherever its close button sits now.
    await pages.apple.keyboard.press('Escape');
    await pages.apple.waitForTimeout(200);

    // Command Bar window over GitHub, with a query that several open tabs answer: each says
    // "Switch to Tab", as in Arc.
    const cmdHost = pages.repo;
    await cmdHost.bringToFront();
    await cmdHost.mouse.move(900, 240);
    await cmdHost.waitForTimeout(500);
    const cmdTabId = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((tab) => tab.url?.startsWith('https://github.com/'))?.id;
    });
    await worker.evaluate(async (tabId) => {
      if (tabId !== undefined) await chrome.tabs.sendMessage(tabId, { arclineCommandBar: 'open' });
    }, cmdTabId);
    await cmdHost.locator('#arcline-overlay-host iframe[title="Arcline Command Bar"]').waitFor({
      state: 'visible',
      timeout: 15_000,
    });
    const cmdFrame = cmdHost.frameLocator(
      '#arcline-overlay-host iframe[title="Arcline Command Bar"]',
    );
    await cmdFrame.locator('input[role="combobox"]').pressSequentially('JavaScript', { delay: 60 });
    await cmdHost.waitForTimeout(900);
    await cmdHost.screenshot({ path: join(outDir, 'arcline-command-bar.png') });
    await cmdHost.keyboard.press('Escape');
    await cmdHost.keyboard.press('Escape');
    await cmdHost.waitForTimeout(300);
    for (const name of ['mdn', 'wikijs']) await pages[name].close();

    // Slide 2: the Tab Switcher (⌃Q held) with page pictures, over the Node.js site. Each page is
    // in front for a moment first, the way a person reads it, so its picture is taken.
    // Wikipedia and Apple to the Reading Space, so the switcher has a row per Space, not the
    // same four tabs twice. Sent from an extension page, as the sidebar sends it.
    const mover = await context.newPage();
    await mover.goto(`chrome-extension://${extensionId}/guide.html`);
    await mover.evaluate(async (reading) => {
      const root = (await chrome.storage.local.get('arcline:root'))['arcline:root'];
      const target = (await chrome.bookmarks.getChildren(root.rootId)).find(
        (s) => !s.url && s.title === reading,
      );
      if (!target) throw new Error(`no Space ${reading}`);
      for (const t of await chrome.tabs.query({})) {
        if (t.id === undefined || !/wikipedia\.org|apple\.com/.test(t.url ?? '')) continue;
        await chrome.runtime.sendMessage({
          arclineCommand: {
            type: 'moveTab',
            windowId: t.windowId,
            tabId: t.id,
            spaceId: target.id,
          },
        });
      }
    }, copy.reading);
    await mover.close();
    for (const name of ['apple', 'wiki', 'repo', 'docs']) {
      await pages[name].bringToFront();
      await pages[name].mouse.move(900, 300);
      await pages[name].waitForTimeout(1400);
    }
    // The window's first, empty tab is not part of the story.
    await worker.evaluate(async () => {
      const blank = (await chrome.tabs.query({})).filter(
        (t) => t.url === 'about:blank' && t.id !== undefined,
      );
      if (blank.length > 0) await chrome.tabs.remove(blank.map((t) => t.id));
    });
    const host = pages.docs;
    await host.bringToFront();
    await host.waitForTimeout(400);
    await host.keyboard.down('Control');
    // The hotkey's own entry point: Playwright cannot press an extension shortcut.
    await worker.evaluate(() => globalThis.arclineTabSwitcherCommand(1));
    await host.waitForTimeout(350);
    await worker.evaluate(() => globalThis.arclineTabSwitcherCommand(1));
    let switcher;
    for (let i = 0; i < 50 && !switcher; i++) {
      switcher = host.frames().find((f) => f.url().includes('/tab-switcher.html'));
      if (!switcher) await host.waitForTimeout(100);
    }
    if (!switcher) throw new Error('the Tab Switcher did not open');
    await switcher.locator('.card img.shot').first().waitFor({ state: 'visible', timeout: 10_000 });
    await host.waitForTimeout(700);
    await host.screenshot({ path: join(outDir, 'arcline-tab-switcher.png') });
    await host.keyboard.press('Escape');
    await host.keyboard.up('Control');

    // CWS Small Promo Tile (440x280 opaque PNG), from the captures above before callouts go on.
    const dataUrl = (name) =>
      `data:image/png;base64,${readFileSync(join(outDir, name)).toString('base64')}`;
    const promoPage = await context.newPage();
    await promoPage.setViewportSize({ width: 440, height: 280 });
    await promoPage.setContent(
      smallPromoPoster(
        lang,
        dataUrl('arcline-overlay.png'),
        dataUrl('arcline-command-bar.png'),
        dataUrl('arcline-tab-switcher.png'),
      ),
      { waitUntil: 'load' },
    );
    await promoPage.waitForFunction(() =>
      [...document.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0),
    );
    await promoPage.screenshot({ path: join(outDir, 'arcline-promo-small.png') });
    await promoPage.close();
    execFileSync('sips', [
      '-z',
      '280',
      '440',
      join(outDir, 'arcline-promo-small.png'),
      '--out',
      join(cwsDir, 'arcline-promo-small.png'),
    ]);

    // Slide 5: Dedicated store poster ("Additional features"), not a crop of the in-app guide.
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

    // Stamp single-arrow callouts onto the 3 real-site slides.
    const callouts = calloutsFor(lang);
    for (const [file, callout] of Object.entries(callouts)) {
      await stampCallout(context, join(outDir, file), callout);
    }

    // Export the exact 5 curated CWS screenshots (1280x800 opaque PNG) and clear stale ones.
    const cwsFiles = [
      'arcline-overlay.png',
      'arcline-tab-switcher.png',
      'arcline-command-bar.png',
      'arcline-theme-studio.png',
      'arcline-arc-import.png',
    ];
    for (const stale of [
      // The tools poster stays in docs/screenshots; the store's five slots went to the switcher.
      'arcline-tools.png',
      'arcline-hero.png',
      'arcline-settings.png',
      'arcline-context-menu.png',
      'arcline-gradient.png',
    ]) {
      rmSync(join(cwsDir, stale), { force: true });
    }
    for (const file of cwsFiles) {
      execFileSync('sips', ['-z', '800', '1280', join(outDir, file), '--out', join(cwsDir, file)]);
    }

    console.log(`Captured 5 CWS (1280x800) + Retina screenshots [${lang}] -> ${cwsDir}`);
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
