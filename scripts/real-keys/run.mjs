#!/usr/bin/env node
// Real-keyboard checks for Arcline, in a throwaway Brave profile.
//
// Playwright and CDP type into the page directly, so browser shortcuts (extension commands such as
// the Tab Switcher hotkey) never fire for them. This runner types real OS key events with
// scripts/real-keys/keys.swift, while the browser is driven and read through CDP.
//
//   scripts/verify.sh keys            build, then run every scenario
//   scripts/verify.sh keys --preflight   check posting permission without taking focus
//   scripts/verify.sh keys --list     list scenarios
//   scripts/verify.sh keys --only page-hold,internal-tap --no-build --keep
//   scripts/verify.sh keys --only internal-tap --repeat 5   intermittent failures show up
//   scripts/verify.sh keys --tabs horizontal   (default: vertical-right; also vertical-left)
//   scripts/verify.sh keys --hotkey tab        the switcher on ⌃Tab instead of its default ⌃Q
//   scripts/verify.sh keys --input-source com.apple.keylayout.US
//        type with this input source selected (restored afterwards); a Japanese input method can
//        take ⌃+letter before the browser sees it, so run both ways
//
// It takes over the keyboard for about a minute: the test browser comes to the front, and keys
// stop (exit 3) if another app is brought forward. macOS only; needs Brave and permission for the
// terminal to control the computer (System Settings › Privacy & Security › Accessibility).
// Exit status: 0 when every scenario passed, 1 when any failed, 2 when the setup failed.

import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extensionArgs,
  MAC_BRAVE_PATH,
  waitForArclineWorker,
} from '../../extension/scripts/browser.mjs';
import { captureDuringHold } from './hold.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
if (flag('--help') || flag('-h')) {
  console.log(
    'Usage: scripts/verify.sh keys [--list | --preflight] [--only a,b] [--repeat n] [--tabs horizontal|vertical-left|vertical-right] [--hotkey q|tab] [--input-source id] [--port n] [--no-build] [--keep]',
  );
  process.exit(0);
}
if (flag('--preflight') && argv.length !== 1) fail('--preflight takes no other options');
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (['--list', '--preflight', '--no-build', '--keep'].includes(arg)) continue;
  if (!['--only', '--repeat', '--tabs', '--hotkey', '--input-source', '--port'].includes(arg))
    fail(`Unknown option: ${arg}`);
  const value = argv[++i];
  if (!value || value.startsWith('-')) fail(`Missing value for ${arg}`);
}
const BRAVE = process.env.ARCLINE_BRAVE ?? MAC_BRAVE_PATH;
const PORT = Number(option('--port') ?? 9455);
const only = option('--only')?.split(',');
const repeat = Number(option('--repeat') ?? 1);
if (!Number.isSafeInteger(repeat) || repeat < 1) fail('--repeat must be a positive integer');
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail('Invalid --port');
const tabs = option('--tabs') ?? 'vertical-right';
if (!['horizontal', 'vertical-left', 'vertical-right'].includes(tabs)) fail('Invalid --tabs');
// The Tab Switcher hotkey: its default ⌃Q, or ⌃Tab (bound through the shortcuts page's API).
const hotkey = option('--hotkey') ?? 'q';
if (hotkey !== 'q' && hotkey !== 'tab') {
  console.error('--hotkey is q or tab');
  process.exit(2);
}
const HOT = hotkey;
// Back one card: ⇧ with the hotkey (with ⌃Q the page sees ⇧Q; with ⌃Tab it is the back command).
const BACK = ['shift-down', HOT, 'shift-up'];
const outDir = join(here, 'out', new Date().toISOString().replace(/[:.]/g, '-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------
// Scenarios. `mru` sets the recent-tab order by visiting tabs in that order (the last is active).
// `expect` is the tab that must be active afterwards; `surface` where the Tab Switcher must appear
// (`none` and `frame` both mean no switcher window); `session` what the switcher's last session
// must have been (fields of `arclineTabSwitcherLast`, `connected`: the view connected), so a run in
// which the hotkey never fired cannot pass on an unchanged tab; `check` reads anything else and
// returns the problems it found.

// For screenshots: ⌃ stays down until well after the capture (taken `screenshotAt` + 400 ms after
// the keys start, and screencapture itself takes ~0.2 s), so the picture is always of the hold.
const HOLD2 = ['ctrl-down', HOT, 'wait:400', HOT, 'wait:1400', 'ctrl-up'];
const scenarios = [
  {
    name: 'page-hold',
    what: 'Web page: hold the hotkey, press it again, release → second most recent tab',
    mru: 'ABCD',
    keys: HOLD2,
    expect: 'B',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
    screenshotAt: 700,
  },
  {
    name: 'page-tap',
    what: 'Web page: quick tap of the hotkey → previous tab, nothing shown',
    mru: 'ABCD',
    keys: ['ctrl-down', HOT, 'ctrl-up'],
    expect: 'C',
    surface: 'none',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome' },
  },
  {
    name: 'page-fast',
    what: 'Web page: three fast presses in one hold → fourth tab',
    mru: 'ABCD',
    keys: ['ctrl-down', HOT, HOT, HOT, 'ctrl-up'],
    expect: 'A',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome' },
  },
  {
    name: 'page-back',
    what: 'Web page: hotkey twice, then ⇧ + hotkey → back one card',
    mru: 'ABCD',
    keys: ['ctrl-down', HOT, 'wait:400', HOT, 'wait:300', ...BACK, 'wait:400', 'ctrl-up'],
    expect: 'C',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
  },
  {
    name: 'page-esc',
    what: 'Web page: Esc closes without switching, and the focused field keeps focus',
    mru: 'ABCD',
    focusProbe: true,
    keys: ['ctrl-down', HOT, 'wait:400', 'esc', 'wait:200', 'ctrl-up'],
    expect: 'D',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'cancel', reason: 'outcome', connected: true },
  },
  {
    name: 'internal-hold',
    what: 'brave://settings: hotkey twice, release → centered window, second most recent tab',
    mru: 'ABCD',
    internal: true,
    keys: HOLD2,
    expect: 'C',
    surface: 'window',
    session: { surface: 'window', outcome: 'switch', reason: 'outcome', connected: true },
    screenshotAt: 700,
  },
  {
    name: 'internal-tap',
    what: 'brave://settings: hotkey released after 40 ms → previous tab',
    mru: 'ABCD',
    internal: true,
    // The switcher window has focus ~25 ms after the hotkey but its view loads later; a release in
    // between must still count (public/tab-switcher-early.js). 40 ms is faster than a person taps.
    keys: ['ctrl-down', 'wait:30', HOT, 'wait:40', 'ctrl-up'],
    expect: 'D',
    surface: 'window',
    session: { surface: 'window', outcome: 'switch', reason: 'outcome', connected: true },
  },
  {
    name: 'omnibox-hold',
    what: 'Typing in the address bar: hold the hotkey, release → centered window, previous tab',
    mru: 'ABCD',
    keys: ['cmd-l', 'wait:300', 'ctrl-down', HOT, 'wait:600', 'ctrl-up'],
    expect: 'C',
    surface: 'window',
    session: { surface: 'window', outcome: 'switch', reason: 'outcome', connected: true },
  },
  {
    name: 'letters-back',
    what: 'Web page: hotkey three times, then ⌃A and ⌃B each move back one card',
    mru: 'ABCD',
    keys: [
      'ctrl-down',
      HOT,
      'wait:300',
      HOT,
      'wait:300',
      HOT,
      'wait:300',
      'a',
      'wait:300',
      'b',
      'wait:400',
      'ctrl-up',
    ],
    expect: 'C',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
  },
  {
    name: 'space-rows',
    what: 'Spaces: ⌃P ⌃P ⌃N ⌃P keeps the column (Work, 2nd card), ⌃F twice goes around the row, release → that tab and its Space',
    // G is in Play, E and F in Work (see setUp); Play and Work are the last two rows.
    mru: 'EFG',
    keys: [
      'ctrl-down',
      HOT,
      'wait:300',
      'p',
      'wait:300',
      'p',
      'wait:300',
      'n',
      'wait:300',
      'p',
      'wait:300',
      'f',
      'wait:300',
      'f',
      'wait:2000',
      'ctrl-up',
    ],
    expect: 'E',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
    screenshotAt: 2500,
    check: async (ctx) => {
      const space = await activeSpaceTitle(ctx);
      return space === 'Work' ? [] : [`the sidebar is on Space ${space}, expected Work`];
    },
  },
  {
    name: 'space-arrows',
    what: 'Spaces: ⌃P wraps up to the last row, ↓ wraps back to the recent row, → one right',
    // Recent row: G (in front), F, E, … ↓ lands on F (the most recent card not in front), → on E.
    mru: 'EFG',
    keys: [
      'ctrl-down',
      HOT,
      'wait:300',
      'p',
      'wait:300',
      'down',
      'wait:300',
      'right',
      'wait:400',
      'ctrl-up',
    ],
    expect: 'E',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
    check: async (ctx) => {
      const space = await activeSpaceTitle(ctx);
      return space === 'Work' ? [] : [`the sidebar is on Space ${space}, expected Work`];
    },
  },
  {
    name: 'sidebar-toggle',
    what: 'Toggle Sidebar (its default ⌃G) docks Arcline beside the page, and again hides it',
    mru: 'ABCD',
    keys: ['ctrl-down', 'g', 'ctrl-up', 'wait:900'],
    expect: 'D',
    surface: 'none',
    check: async (ctx) => ((await dockedInPage(ctx)) ? [] : ['the sidebar did not dock']),
    again: {
      keys: ['ctrl-down', 'g', 'ctrl-up', 'wait:900'],
      check: async (ctx) => ((await dockedInPage(ctx)) ? ['the sidebar did not undock'] : []),
    },
  },
  {
    name: 'pin-toggle',
    what: 'Pin/Unpin Tab (its default ⌃⇧D) pins the page, and again unpins it',
    mru: 'ABCD',
    keys: ['ctrl-down', 'shift-down', 'd', 'shift-up', 'ctrl-up', 'wait:900'],
    expect: 'D',
    surface: 'none',
    check: async (ctx) => {
      const n = await pinnedCount(ctx, 'D');
      return n === 1 ? [] : [`page D has ${n} pins, expected 1`];
    },
    again: {
      keys: ['ctrl-down', 'shift-down', 'd', 'shift-up', 'ctrl-up', 'wait:900'],
      check: async (ctx) => {
        const n = await pinnedCount(ctx, 'D');
        return n === 0 ? [] : [`page D still has ${n} pin(s)`];
      },
    },
  },
  {
    // Last: it closes page B (and opens it again afterwards).
    name: 'close-tab',
    what: 'Web page: hotkey twice (B), ⌫ closes B and selects A in its place, release → A',
    mru: 'ABCD',
    keys: ['ctrl-down', HOT, 'wait:400', HOT, 'wait:600', 'backspace', 'wait:800', 'ctrl-up'],
    expect: 'A',
    surface: 'frame',
    session: { surface: 'frame', outcome: 'switch', reason: 'outcome', connected: true },
    check: async (ctx) => {
      const gone = !pageOf(ctx, 'B');
      if (gone) await (await ctx.newPage()).goto(`${base}/page/B`);
      return gone ? [] : ['page B is still open'];
    },
  },
];

async function dockedInPage(ctx) {
  const { share, url } = await (await worker(ctx)).evaluate(async () => {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
    const page = await chrome.tabs.sendMessage(
      tab.id,
      { arclinePreviewClear: true },
      { frameId: 0 },
    );
    return { share: page.dockedShare ?? 0, url: tab.url };
  });
  if (share <= 0) return false;
  const page = ctx.pages().find((p) => p.url() === url);
  const frame = page?.frames().find((f) => f.url().includes('/sidepanel.html?mode=overlay'));
  if (!frame) return false;
  return frame
    .evaluate(() => Boolean(document.querySelector('[data-arcline-ready="true"]')))
    .catch(() => false);
}

async function activeSpaceTitle(ctx) {
  return (await worker(ctx)).evaluate(async () => {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    const res = await chrome.storage.session.get('arcline:activeSpaces');
    const id = res['arcline:activeSpaces']?.[win.id];
    return id ? (await chrome.bookmarks.get(id))[0]?.title : undefined;
  });
}

async function pinnedCount(ctx, name) {
  return (await worker(ctx)).evaluate(
    async (url) => (await chrome.bookmarks.search({ url })).length,
    `${base}/page/${name}`,
  );
}

if (flag('--list')) {
  for (const s of scenarios) console.log(`${s.name.padEnd(16)} ${s.what}`);
  process.exit(0);
}
for (const name of only ?? []) {
  if (!scenarios.some((s) => s.name === name)) fail(`Unknown --only scenario: ${name}`);
}
const chosen = only ? scenarios.filter((s) => only.includes(s.name)) : scenarios;
const selected = Array.from({ length: repeat }, () => chosen).flat();
if (selected.length === 0) {
  console.error(`No scenario named ${only?.join(', ')}; see --list.`);
  process.exit(2);
}

// ---------------------------------------------------------------------------------------------
// Setup

function fail(message) {
  console.error(`setup failed: ${message}`);
  process.exit(2);
}

if (process.platform !== 'darwin') fail('macOS only (real key events go through CoreGraphics).');
if (!existsSync(BRAVE)) fail(`Brave not found at ${BRAVE} (set ARCLINE_BRAVE).`);

const keysBin = join(here, '.bin/keys');
const keysSrc = join(here, 'keys.swift');
if (!existsSync(keysBin) || statSync(keysBin).mtimeMs < statSync(keysSrc).mtimeMs) {
  mkdirSync(dirname(keysBin), { recursive: true });
  execFileSync('swiftc', ['-O', keysSrc, '-o', keysBin], { stdio: 'inherit' });
}
try {
  execFileSync(keysBin, ['--preflight'], { stdio: 'inherit' });
} catch {
  fail('Real input unavailable. The test browser was not started.');
}
if (flag('--preflight')) {
  console.log('macOS allows posting keyboard and pointer events.');
  process.exit(0);
}
const { chromium } = createRequire(join(root, 'extension/package.json'))('@playwright/test');
if (!flag('--no-build'))
  execFileSync(join(root, 'scripts/build.sh'), { cwd: root, stdio: 'inherit' });
const dist = join(root, 'extension/dist');
if (!existsSync(join(dist, 'manifest.json')))
  fail('extension/dist is missing; run without --no-build.');

// The input source keys are typed with. A Japanese input method may take ⌃+letter itself.
const inputSourceBin = join(here, '.bin/input-source');
const inputSourceSrc = join(here, 'input-source.swift');
if (
  !existsSync(inputSourceBin) ||
  statSync(inputSourceBin).mtimeMs < statSync(inputSourceSrc).mtimeMs
) {
  execFileSync('swiftc', ['-O', inputSourceSrc, '-o', inputSourceBin], { stdio: 'inherit' });
}
const inputSource = (id) =>
  execFileSync(inputSourceBin, id ? [id] : [], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const originalInputSource = inputSource();
const wantedInputSource = option('--input-source');
if (wantedInputSource) {
  try {
    inputSource(wantedInputSource);
  } catch {
    fail(
      `no enabled input source ${wantedInputSource} (System Settings › Keyboard › Input Sources)`,
    );
  }
}
const restoreInputSource = () => {
  if (wantedInputSource) inputSource(originalInputSource);
};
process.on('exit', restoreInputSource);

// A browser still listening on the port (left by a run that crashed) would be driven instead of
// the one launched below, and every scenario would fail for no visible reason.
const portTaken = await new Promise((r) => {
  const probe = createServer().once('error', () => r(true));
  probe.listen(PORT, '127.0.0.1', () => probe.close(() => r(false)));
});
if (portTaken) fail(`port ${PORT} is in use (a test Brave left running?); close it or pass --port`);

// Local pages A–G, each with a text field for the focus check.
const server = createServer((req, res) => {
  const name = /^\/page\/([A-Z])$/.exec(req.url ?? '')?.[1] ?? '?';
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>Page ${name}</title><h1>Page ${name}</h1><input id="probe">`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'arcline-real-keys-'));
// Lay the browser out like the one Arcline is used in: vertical tabs on the right. The page area,
// where the Tab Switcher frame is centered and the sidebar edge lives, moves with them.
// `--tabs horizontal` checks the default layout instead.
mkdirSync(join(profile, 'Default'), { recursive: true });
writeFileSync(
  join(profile, 'Default', 'Preferences'),
  JSON.stringify({
    brave: {
      tabs: {
        vertical_tabs_enabled: tabs !== 'horizontal',
        vertical_tabs_on_right: tabs === 'vertical-right',
      },
    },
  }),
);
const brave = spawn(
  BRAVE,
  [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    ...extensionArgs(dist, { brave: true }),
    ...['A', 'B', 'C', 'D'].map((n) => `${base}/page/${n}`),
  ],
  { stdio: 'ignore' },
);
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (!flag('--keep')) {
    brave.kill();
    await sleep(800);
    rmSync(profile, { recursive: true, force: true });
  }
  server.close();
}
process.on('SIGINT', () => cleanup().then(() => process.exit(130)));

// Leave Chromium's real focus and visibility alone, including during setup and inspection.
async function withBrowser(fn) {
  let browser;
  for (let i = 0; i < 60 && !browser; i++) {
    browser = await chromium
      .connectOverCDP(`http://127.0.0.1:${PORT}`, { noDefaults: true })
      .catch(() => undefined);
    if (!browser) await sleep(500);
  }
  if (!browser) throw new Error(`Brave did not open its debugging port ${PORT}`);
  try {
    return await fn(browser.contexts()[0]);
  } finally {
    await browser.close().catch(() => undefined);
  }
}

async function worker(ctx) {
  return waitForArclineWorker(ctx, { timeout: 10_000 });
}
const pageOf = (ctx, name) => ctx.pages().find((p) => p.url() === `${base}/page/${name}`);

async function setUp() {
  await withBrowser(async (ctx) => {
    const extId = new URL((await worker(ctx)).url()).host;
    // Fresh installs open the onboarding page; keep only pages A–D.
    await sleep(1500);
    for (const p of ctx.pages()) if (!p.url().startsWith(base)) await p.close();

    // A fresh install must have the switcher on ⌃Q by itself. With --hotkey tab, give the two
    // switcher commands ⌃Tab and ⌃⇧Tab: the shortcuts page refuses Tab, but its API accepts it, and
    // Brave on macOS then hands ⌃Tab to Arcline.
    const suggested = await (await worker(ctx)).evaluate(
      async () =>
        (await chrome.commands.getAll()).find((c) => c.name === 'open-tab-switcher')?.shortcut,
    );
    if (hotkey === 'q' && suggested !== '⌃Q') {
      throw new Error(`a fresh install has the Tab Switcher on "${suggested}", expected ⌃Q`);
    }
    const page = await ctx.newPage();
    await page.goto('brave://extensions/shortcuts');
    const bound = await page.evaluate(
      async ([id, tab]) => {
        const set = (commandName, keybinding) =>
          new Promise((r) =>
            chrome.developerPrivate.updateExtensionCommand(
              { extensionId: id, commandName, keybinding },
              () => r(chrome.runtime.lastError?.message ?? 'ok'),
            ),
          );
        return [
          ...(tab
            ? [
                await set('open-tab-switcher', 'Ctrl+Tab'),
                await set('open-tab-switcher-back', 'Ctrl+Shift+Tab'),
              ]
            : []),
        ];
      },
      [extId, hotkey === 'tab'],
    );
    await page.close();
    if (bound.some((r) => r !== 'ok'))
      throw new Error(`could not bind the shortcuts: ${bound.join(', ')}`);

    // Two more Spaces: Work with pages E and F, Play with G (created in that order, so they are the
    // last two rows of the switcher).
    const guide = await ctx.newPage();
    await guide.goto(`chrome-extension://${extId}/guide.html`);
    await guide.evaluate(
      async (pages) => {
        const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
        const send = (cmd) => chrome.runtime.sendMessage({ arclineCommand: cmd });
        const root = (await chrome.storage.local.get('arcline:root'))['arcline:root'];
        for (const name of ['Work', 'Play'])
          await send({ type: 'createSpace', windowId: win.id, name });
        const spaces = await chrome.bookmarks.getChildren(root.rootId);
        const idOf = (name) => spaces.find((n) => n.title === name && !n.url)?.id;
        for (const [space, url] of pages) {
          await send({ type: 'openTab', windowId: win.id, spaceId: idOf(space), url });
        }
      },
      [
        ['Work', `${base}/page/E`],
        ['Work', `${base}/page/F`],
        ['Play', `${base}/page/G`],
      ],
    );
    await guide.close();
    await sleep(800);
    for (const name of 'EFG') {
      if (!pageOf(ctx, name)) throw new Error(`page ${name} did not open in its Space`);
    }

    await instrument(ctx);
  });
}

// Count the switcher windows and the hotkey commands the extension sees. The counters live in the
// Service Worker, so a restart loses them: `__verifyBoot` tells the next snapshot it happened.
async function instrument(ctx) {
  await (await worker(ctx)).evaluate(() => {
    globalThis.__verifyBoot = true;
    chrome.windows.onCreated.addListener((w) => {
      if (w.type !== 'popup') return;
      globalThis.__verifyPopups = (globalThis.__verifyPopups ?? 0) + 1;
      globalThis.__verifyPopupIds = [...(globalThis.__verifyPopupIds ?? []), w.id];
    });
    chrome.windows.onFocusChanged.addListener((id) => {
      if (globalThis.__verifyPopupIds?.includes(id) && !globalThis.__verifyPopupFocusAt) {
        globalThis.__verifyPopupFocusAt = Date.now();
      }
    });
    chrome.commands.onCommand.addListener(() => {
      globalThis.__verifyCommands = (globalThis.__verifyCommands ?? 0) + 1;
      globalThis.__verifyCommandAt ??= Date.now();
    });
  });
}

async function snapshot(ctx, reset = false) {
  return (await worker(ctx)).evaluate(async (resetCounters) => {
    const wins = await chrome.windows.getAll({ populate: true });
    const normal = wins.find((w) => w.type === 'normal');
    const active = normal?.tabs?.find((t) => t.active);
    const result = {
      active: active?.url ?? '',
      popupsOpen: wins.filter((w) => w.type === 'popup').length,
      popupsCreated: globalThis.__verifyPopups ?? 0,
      instrumented: globalThis.__verifyBoot === true,
      commands: globalThis.__verifyCommands ?? 0,
      lastSession: globalThis.arclineTabSwitcherLast ?? null,
      // How long after the first hotkey command the switcher window took focus.
      popupFocusMs:
        globalThis.__verifyPopupFocusAt && globalThis.__verifyCommandAt
          ? globalThis.__verifyPopupFocusAt - globalThis.__verifyCommandAt
          : null,
      bounds: normal ? [normal.left, normal.top, normal.width, normal.height] : null,
    };
    if (resetCounters) {
      globalThis.__verifyPopups = 0;
      globalThis.__verifyCommands = 0;
      globalThis.__verifyCommandAt = undefined;
      globalThis.arclineTabSwitcherLast = undefined;
      globalThis.__verifyPopupFocusAt = undefined;
    }
    return result;
  }, reset);
}

const label = (url) =>
  /\/page\/([A-Z])$/.exec(url)?.[1] ?? (url.startsWith('chrome://settings') ? 'settings' : url);

async function runKeys(steps) {
  await new Promise((resolveRun, rejectRun) => {
    const child = spawn(keysBin, [String(brave.pid), ...steps], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (d) => {
      err += d;
    });
    child.once('error', rejectRun);
    child.once('close', (code) =>
      code === 0 ? resolveRun() : rejectRun(new Error(err.trim() || `keys exited ${code}`)),
    );
  });
}

// The share of dark pixels in a band across the middle of the page area, where the switcher
// panel (dark) sits over the white test page. The band fits both tab layouts: the page area's
// middle is at ~41% of the window width with vertical tabs on the right, 50% without.
function darkShareNearCenter(png) {
  const bmp = join(outDir, '.probe.bmp');
  execFileSync('sips', ['-s', 'format', 'bmp', png, '--out', bmp], { stdio: 'ignore' });
  const b = readFileSync(bmp);
  const offset = b.readUInt32LE(10);
  const width = b.readInt32LE(18);
  const rawHeight = b.readInt32LE(22);
  const height = Math.abs(rawHeight);
  const bytes = b.readUInt16LE(28) / 8;
  const stride = Math.ceil((width * bytes) / 4) * 4;
  let dark = 0;
  let total = 0;
  for (let y = Math.round(height * 0.45); y < Math.round(height * 0.52); y += 2) {
    const row = rawHeight > 0 ? height - 1 - y : y;
    for (let x = Math.round(width * 0.38); x < Math.round(width * 0.5); x += 2) {
      const i = offset + row * stride + x * bytes;
      const lum = 0.11 * b[i] + 0.59 * b[i + 1] + 0.3 * b[i + 2];
      if (lum < 90) dark++;
      total++;
    }
  }
  rmSync(bmp, { force: true });
  return dark / total;
}

// Runs only in the local fixture. Keep the last focus transitions, never field contents or keys.
function inspectProbe(start) {
  const target = () => {
    const active = document.activeElement;
    if (active?.id === 'probe') return '#probe';
    return active?.tagName.toLowerCase() ?? 'none';
  };
  if (start) {
    window.__focusTrace?.stop();
    const events = [];
    const controller = new AbortController();
    const record = (event) => {
      events.push(`${event.type}>${target()}@${Math.round(performance.now())}`);
      if (events.length > 16) events.shift();
    };
    for (const type of ['focus', 'blur', 'focusin', 'focusout']) {
      window.addEventListener(type, record, { signal: controller.signal });
    }
    window.__focusTrace = { events, stop: () => controller.abort() };
    document.getElementById('probe')?.focus({ preventScroll: true });
  } else {
    window.__focusTrace?.stop();
  }
  return {
    target: target(),
    focused: document.hasFocus(),
    hidden: document.hidden,
    events: window.__focusTrace?.events ?? null,
  };
}

async function runScenario(s) {
  const problems = [];
  const before = await withBrowser(async (ctx) => {
    for (const p of ctx.pages()) if (p.url().startsWith('chrome://settings')) await p.close();
    for (const name of s.mru) {
      await pageOf(ctx, name)?.bringToFront();
      await sleep(150);
    }
    if (s.internal) {
      // Opened the way a person would (a new active tab), not through CDP: a page brought to the
      // front over CDP can leave the browser's own focus, and so the hotkey, on the previous tab.
      await (await worker(ctx)).evaluate(() =>
        chrome.tabs.create({ url: 'chrome://settings', active: true }),
      );
      await sleep(600);
    }
    if (s.focusProbe) {
      const page = pageOf(ctx, s.mru.at(-1));
      if (!page) throw new Error('focus probe page missing before the hotkey');
      const probe = await page.evaluate(inspectProbe, true);
      if (probe.target !== '#probe' || probe.hidden) {
        throw new Error(`focus probe not ready before the hotkey: ${JSON.stringify(probe)}`);
      }
    }
    const state = await snapshot(ctx, true);
    if (!state.instrumented) await instrument(ctx);
    return state;
  });

  // Park the pointer in the middle of the window first: where it was left (the left edge opens
  // the sidebar on hover, and the sidebar takes focus) must not decide the result.
  const park = before.bounds
    ? [
        `move:${before.bounds[0] + Math.round(before.bounds[2] / 2)},${before.bounds[1] + Math.round(before.bounds[3] / 2)}`,
      ]
    : [];
  const typing = runKeys([...park, ...s.keys]);
  if (s.screenshotAt && before.bounds) {
    await captureDuringHold(typing, s.screenshotAt + 400, () => {
      let file = join(outDir, `${s.name}.png`);
      for (let n = 2; existsSync(file); n++) file = join(outDir, `${s.name}-${n}.png`);
      execFileSync('screencapture', ['-x', `-R${before.bounds.join(',')}`, file]);
      console.log(`   screenshot ${file}`);
      if (s.surface === 'frame') {
        const dark = darkShareNearCenter(file);
        if (dark < 0.5) {
          problems.push(
            `the list was not on screen while ⌃ was held (${Math.round(dark * 100)}% dark near the middle of the page)`,
          );
        }
      }
    });
  } else {
    await typing;
  }
  await sleep(700);

  await withBrowser(async (ctx) => {
    const after = await snapshot(ctx);
    if (!after.instrumented) {
      problems.push(
        'the Service Worker restarted during the scenario, so its counters are gone; run it again',
      );
    }
    if (s.session) {
      const last = after.lastSession;
      const seen = last && { ...last, connected: last.connectedMs !== null };
      if (after.commands === 0) problems.push('no hotkey command reached Arcline');
      if (!seen) problems.push('the Tab Switcher never ran a session');
      else {
        for (const [key, want] of Object.entries(s.session)) {
          if (seen[key] !== want)
            problems.push(`switcher session ${key} was ${seen[key]}, expected ${want}`);
        }
      }
    }
    if (s.expect && label(after.active) !== s.expect) {
      problems.push(
        `active tab ${label(after.active)}, expected ${s.expect} (${after.commands} hotkey command(s) reached Arcline; last switcher session ${JSON.stringify(after.lastSession)})`,
      );
    }
    if (after.popupsOpen > 0) {
      problems.push(
        `${after.popupsOpen} switcher window(s) left open (window focused ${after.popupFocusMs ?? '?'} ms after the hotkey)`,
      );
    }
    if (s.surface === 'frame' && after.lastSession) {
      console.log(
        `   ${s.name}: list connected ${after.lastSession.connectedMs ?? '-'} ms after the hotkey`,
      );
    }
    if (s.surface === 'window' && after.popupFocusMs !== null) {
      console.log(
        `   ${s.name}: switcher window focused ${after.popupFocusMs} ms after the hotkey`,
      );
    }
    if (s.surface === 'window' && after.popupsCreated !== 1) {
      problems.push(`expected the switcher window, ${after.popupsCreated} opened`);
    }
    if (s.surface !== 'window' && after.popupsCreated !== 0) {
      problems.push(`expected no switcher window, ${after.popupsCreated} opened`);
    }
    if (s.focusProbe) {
      const probe = await pageOf(ctx, s.expect)?.evaluate(inspectProbe, false);
      if (!probe) problems.push('focus probe page missing after the hotkey');
      else if (probe.target !== '#probe' || !probe.focused || probe.hidden || !probe.events)
        problems.push(`focus probe after the hotkey: ${JSON.stringify(probe)}`);
    }
    if (s.check) problems.push(...(await s.check(ctx)));
    if (problems.length && after.commands === 0 && !s.session) {
      problems.push('no command reached Arcline: macOS or another app may own this shortcut');
    }
  });
  if (s.again && problems.length === 0) {
    await runKeys(s.again.keys);
    await sleep(400);
    await withBrowser(async (ctx) => {
      problems.push(...(await s.again.check(ctx)).map((p) => `second press: ${p}`));
    });
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Run

let failed = 0;
try {
  await setUp();
  console.log(`Hotkey ⌃${hotkey === 'q' ? 'Q' : 'Tab'}, input source ${inputSource()}.`);
  console.log(
    `Arcline real-key checks (${selected.length}). The test browser takes the keyboard; do not type.`,
  );
  mkdirSync(outDir, { recursive: true });
  for (const s of selected) {
    const problems = await runScenario(s).catch((err) => [
      String(err?.message ?? err).split('\n')[0],
    ]);
    if (problems.length) failed += 1;
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${s.name.padEnd(16)} ${s.what}`);
    for (const p of problems) console.log(`     ${p}`);
  }
} catch (err) {
  await cleanup();
  fail(String(err?.message ?? err).split('\n')[0]);
}
console.log(`\n${selected.length - failed}/${selected.length} passed. Output: ${outDir}`);
await cleanup();
process.exit(failed ? 1 : 0);
