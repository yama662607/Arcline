#!/usr/bin/env node
// Fills the Chrome Web Store Developer Dashboard from a submission folder (see cws-listing.mjs).
//
//   node scripts/cws-submit.mjs prepare     write release/cws-listing/ from docs/store and
//                                            CHROMEWEBSTORE.md (fill and submit do this first)
//   node scripts/cws-submit.mjs check       validate the folder and read the dashboard, change nothing
//   node scripts/cws-submit.mjs fill        upload the package, replace text and images, save the draft
//   node scripts/cws-submit.mjs submit      fill, then send the draft for review
//
// Options: --dir <folder>, --skip-images, --skip-package, --port <n> (default 9333).
//
// The Chrome Web Store blocks extensions (including the Playwright extension) from scripting its
// pages, so this drives a dedicated browser profile over CDP instead. The first run opens that
// browser; sign in to the publisher account there once and the profile keeps the session.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { loadListing, prepareFromDocs } from './cws-listing.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_DIR = join(REPO_ROOT, 'release/cws-listing');
const PROFILE_DIR =
  process.env.CWS_PROFILE ?? join(homedir(), '.local/share/cws-publisher/browser-profile');
const BROWSERS = [
  process.env.CWS_BROWSER,
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

// Dashboard labels, pinned to Japanese with ?hl=ja so they do not follow the account language.
const UI = {
  uploadPackage: '新しいパッケージをアップロード',
  chooseFile: 'ファイルを選択',
  save: '下書きとして保存する',
  submit: '審査のため送信',
  deleteImage: /^画像を削除/,
  confirmDelete: '削除',
  languageCombo: /言語/,
  localizedScreenshots: /^ローカライズ版スクリーンショット/,
  globalScreenshots: /^全言語向けスクリーンショット/,
  promoSmall: /^プロモーション タイル（小）/,
  promoMarquee: /^マーキー プロモーション タイル/,
  submitted: '審査のために送信されました',
  pending: '審査待ち',
};

const log = (message) => console.log(`• ${message}`);

function parseArgs(argv) {
  const [command = 'check', ...rest] = argv;
  const options = { command, dir: DEFAULT_DIR, port: 9333 };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--dir') options.dir = resolve(rest[++i]);
    else if (arg === '--port') options.port = Number(rest[++i]);
    else if (arg === '--skip-images') options.skipImages = true;
    else if (arg === '--skip-package') options.skipPackage = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!['prepare', 'check', 'fill', 'submit'].includes(command)) {
    throw new Error(`Unknown command: ${command} (prepare | check | fill | submit)`);
  }
  return options;
}

async function cdpUp(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`);
    return res.ok;
  } catch {
    return false;
  }
}

async function connect(port) {
  if (!(await cdpUp(port))) {
    const executable = BROWSERS.find((path) => existsSync(path));
    if (!executable)
      throw new Error('No Brave or Chrome found; set CWS_BROWSER to a Chromium binary');
    mkdirSync(PROFILE_DIR, { recursive: true });
    log(`Starting ${basename(executable)} with the store profile on port ${port}`);
    spawn(
      executable,
      [
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${PROFILE_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
      ],
      { detached: true, stdio: 'ignore' },
    ).unref();
    for (let i = 0; i < 40 && !(await cdpUp(port)); i++) await sleep(250);
    if (!(await cdpUp(port))) throw new Error(`The browser did not open port ${port}`);
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  const page = await context.newPage();
  return { browser, page };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function dashboardUrl(settings, tab) {
  return `https://chrome.google.com/webstore/devconsole/${settings.publisherId}/${settings.itemId}/edit/${tab}?hl=ja`;
}

/** The dashboard does not always go network-idle: wait a while for it, then carry on. */
async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
}

async function goto(page, url) {
  await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
  await settle(page);
}

/** Waits for text the tab draws after it loads; the readers below say what they could not find. */
async function drawn(page, pattern) {
  await page
    .getByText(pattern)
    .first()
    .waitFor({ timeout: 30_000 })
    .catch(() => {});
}

async function open(page, settings, tab) {
  await goto(page, dashboardUrl(settings, tab));
  if (page.url().includes('accounts.google.com')) {
    log('Sign in to the publisher account in the opened browser window; waiting up to 5 minutes');
    await page.bringToFront();
    // Match the host, not the text: the sign-in page's address carries the dashboard's in its query.
    await page.waitForURL(
      (url) => url.host === 'chrome.google.com' && url.pathname.startsWith('/webstore/devconsole/'),
      { timeout: 5 * 60_000 },
    );
    await goto(page, dashboardUrl(settings, tab));
  }
}

/** The status line under the item title, e.g. "公開済み - 一般公開", "審査待ち", "拒否". */
async function itemStatus(page) {
  await drawn(page, /ステータス:/);
  const text = await page.locator('body').innerText();
  return text.match(/ステータス:\s*(.+)/)?.[1].trim() ?? 'unknown';
}

/** Draft and published package versions as the Package tab shows them. */
async function packageVersions(page) {
  await drawn(page, /バージョン\s+\d/);
  const text = await page.locator('body').innerText();
  const versions = [...text.matchAll(/バージョン\s+(\d+(?:\.\d+)*)/g)].map((m) => m[1]);
  return { draft: versions[0] ?? null, published: versions[1] ?? null };
}

async function uploadPackage(page, listing, version) {
  await open(page, listing.settings, 'package');
  const before = await packageVersions(page);
  if (before.draft === version) {
    log(`Package: the draft is already ${version}; not uploading`);
    return;
  }
  log(`Package: uploading ${basename(listing.packagePath)} (draft is ${before.draft})`);
  await page.getByRole('button', { name: UI.uploadPackage }).click();
  const chooser = page.waitForEvent('filechooser');
  await page
    .getByRole('dialog')
    .filter({ visible: true })
    .getByRole('button', { name: UI.chooseFile })
    .click();
  await (await chooser).setFiles(listing.packagePath);
  await page.waitForURL(/\/edit\/listing/, { timeout: 120_000 }).catch(() => {});
  await open(page, listing.settings, 'package');
  const after = await packageVersions(page);
  if (after.draft !== version) {
    throw new Error(`Package upload did not take: draft is ${after.draft}, expected ${version}`);
  }
  log(`Package: draft is now ${after.draft}`);
}

async function selectLanguage(page, lang) {
  const combo = page.getByRole('combobox').filter({ hasText: UI.languageCombo });
  if ((await combo.innerText()).includes(`– ${lang}`)) return;
  await combo.click();
  const option = page.locator(`[role=option][data-value="${lang}"]`);
  await option.click();
  await page.waitForFunction(
    (code) =>
      [...document.querySelectorAll('[role=combobox]')].some((el) =>
        el.textContent.includes(`– ${code}`),
      ),
    lang,
  );
  // A click on the combobox while the list is still closing does not open it again.
  await option.waitFor({ state: 'hidden' });
  await settle(page);
}

/** The smallest block whose text starts with the section label and that holds a file input. */
function section(page, label) {
  return page
    .locator('div')
    .filter({ hasText: label })
    .filter({ has: page.locator('input[type=file]') })
    .last();
}

async function replaceImages(page, label, files, name) {
  const block = section(page, label);
  const deletes = block.getByRole('button', { name: UI.deleteImage });
  for (let count = await deletes.count(); count > 0; count--) {
    await deletes.first().click({ force: true });
    await page
      .getByRole('dialog')
      .filter({ visible: true })
      .getByRole('button', { name: UI.confirmDelete })
      .click();
    await expectCount(deletes, count - 1, `${name}: delete`);
  }
  for (const [index, file] of files.entries()) {
    await block.locator('input[type=file]').setInputFiles(file);
    await expectCount(deletes, index + 1, `${name}: upload ${basename(file)}`);
  }
  log(`${name}: ${files.length} image(s)`);
}

async function expectCount(locator, count, what) {
  for (let i = 0; i < 240; i++) {
    if ((await locator.count()) === count) return;
    await sleep(250);
  }
  throw new Error(`${what}: expected ${count} image(s), found ${await locator.count()}`);
}

async function save(page) {
  const button = page.getByRole('button', { name: UI.save });
  if (!(await button.isEnabled())) return;
  await button.click();
  // The button greys out once the draft is stored; a toast from an earlier save could linger.
  for (let i = 0; i < 120 && (await button.isEnabled()); i++) await sleep(250);
  if (await button.isEnabled()) throw new Error('Saving the draft did not finish within 30 s');
}

async function fillListing(page, listing, options) {
  await open(page, listing.settings, 'listing');
  for (const { lang, description, screenshots } of listing.languages) {
    await selectLanguage(page, lang);
    const textarea = page.locator('textarea');
    if ((await textarea.inputValue()).replace(/\s+$/, '') !== description) {
      await textarea.fill(description);
      log(`${lang}: description replaced (${description.length} chars)`);
    } else {
      log(`${lang}: description unchanged`);
    }
    if (!options.skipImages) {
      await replaceImages(page, UI.localizedScreenshots, screenshots, `${lang}: screenshots`);
      if (lang === listing.settings.defaultLanguage) {
        await replaceImages(
          page,
          UI.globalScreenshots,
          listing.globalScreenshots,
          'all languages: screenshots',
        );
        if (listing.promoSmall)
          await replaceImages(page, UI.promoSmall, [listing.promoSmall], 'small promo tile');
        if (listing.promoMarquee)
          await replaceImages(page, UI.promoMarquee, [listing.promoMarquee], 'marquee promo tile');
      }
    }
    await save(page);
    log(`${lang}: saved`);
  }
  await selectLanguage(page, listing.settings.defaultLanguage);
}

async function submitForReview(page, listing) {
  await open(page, listing.settings, 'listing');
  const submit = page.getByRole('button', { name: UI.submit });
  if (!(await submit.isEnabled())) {
    throw new Error(
      `The dashboard will not submit yet:\n  ${(await submitBlockers(page)).join('\n  ')}`,
    );
  }
  await submit.click();
  const dialog = page.getByRole('dialog').filter({ visible: true });
  const autoPublish = dialog.getByRole('checkbox');
  if ((await autoPublish.isChecked()) !== listing.settings.autoPublish) await autoPublish.click();
  await dialog.getByRole('button', { name: UI.submit }).click();
  await page.getByText(UI.submitted).first().waitFor({ timeout: 60_000 });
  // The confirmation's OK button is not reliably clickable; the status page is the real answer.
  for (let i = 0; i < 10; i++) {
    await open(page, listing.settings, 'status');
    if ((await itemStatus(page)).includes(UI.pending)) {
      log(
        `Submitted for review (publish on approval: ${listing.settings.autoPublish ? 'yes' : 'no'})`,
      );
      return;
    }
    await sleep(3000);
  }
  throw new Error(
    'Sent the review dialog, but the status never changed to 審査待ち; check the dashboard',
  );
}

/** The dashboard's own list of blockers ("送信できない理由"), if the submit button is disabled. */
async function submitBlockers(page) {
  const why = page.getByRole('button', { name: /送信できない理由/ });
  if (!(await why.isVisible())) return [];
  const before = new Set((await page.locator('body').innerText()).split('\n'));
  await why.click();
  await sleep(1500);
  const lines = (await page.locator('body').innerText()).split('\n');
  await page.keyboard.press('Escape');
  return lines
    .map((line) => line.trim())
    .filter((line) => line && !before.has(line) && line !== 'OK');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const writes = options.command !== 'check' && options.dir === DEFAULT_DIR;
  if (options.command === 'prepare' || writes) {
    prepareFromDocs({ repoRoot: REPO_ROOT, dir: options.dir });
    log(`Wrote ${options.dir} from docs/store and CHROMEWEBSTORE.md`);
  }
  const manifestVersion = JSON.parse(
    readFileSync(join(REPO_ROOT, 'extension/public/manifest.json'), 'utf8'),
  ).version;
  const listing = loadListing({ repoRoot: REPO_ROOT, dir: options.dir, manifestVersion });
  log(
    `Folder OK: ${listing.languages.map((l) => `${l.lang} (${l.screenshots.length} screenshots)`).join(', ')}; package ${basename(listing.packagePath)}`,
  );
  if (options.command === 'prepare') return;

  const { browser, page } = await connect(options.port);
  try {
    await open(page, listing.settings, 'status');
    const status = await itemStatus(page);
    await open(page, listing.settings, 'package');
    const versions = await packageVersions(page);
    log(`Dashboard: status "${status}", draft ${versions.draft}, published ${versions.published}`);
    if (options.command === 'check') return;
    if (status === 'unknown') {
      throw new Error('Could not read the item status; nothing was changed. Run the command again');
    }
    if (status.includes(UI.pending)) {
      throw new Error(
        'The item is waiting for review; cancel that submission in the dashboard before editing',
      );
    }
    if (!options.skipPackage) await uploadPackage(page, listing, manifestVersion);
    await fillListing(page, listing, options);
    if (options.command === 'submit') await submitForReview(page, listing);
    else
      log(
        'Draft saved. Review it in the dashboard, then run the submit command or press 審査のため送信.',
      );
  } finally {
    await page.close();
    await browser.close(); // disconnects; the store browser stays open with its session
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exit(1);
});
