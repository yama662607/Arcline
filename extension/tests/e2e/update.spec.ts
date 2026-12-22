import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Worker } from '@playwright/test';
import { DIST_DIR, resolveBrowserChoice } from './fixtures';

/** The commands of the published 1.0.4: what a person updating from it has bound. */
const keys = (mac: string, other: string) => ({
  suggested_key: { mac, default: other },
});
const COMMANDS_1_0_4 = {
  'toggle-sidebar': { ...keys('MacCtrl+G', 'Alt+Shift+B'), description: 'sidebar' },
  'next-space': { ...keys('MacCtrl+Shift+Right', 'Alt+Shift+Right'), description: 'next' },
  'previous-space': { ...keys('MacCtrl+Shift+Left', 'Alt+Shift+Left'), description: 'previous' },
  'toggle-pin': { ...keys('MacCtrl+Shift+D', 'Alt+Shift+D'), description: 'pin' },
  'open-command-bar': { description: 'command bar' },
};

// Only a real update tells the extension it was updated, so this reloads a build that first
// calls itself 1.0.4 as the current one, in a browser of its own.
test('an update from 1.0.4 leaves the notice to show, and moves the keys', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'arcline-update-'));
  const extension = join(dir, 'extension');
  cpSync(DIST_DIR, extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const current = readFileSync(manifestPath, 'utf8');
  writeFileSync(
    manifestPath,
    JSON.stringify({ ...JSON.parse(current), version: '1.0.4', commands: COMMANDS_1_0_4 }),
  );

  const choice = resolveBrowserChoice();
  const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
    executablePath: choice.executablePath,
    channel: choice.channel,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--headless=new',
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  try {
    const worker: Worker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;

    // Without developer mode a reloaded unpacked extension is switched off.
    const settings = await context.newPage();
    await settings.goto('chrome://extensions');
    await settings.evaluate(() =>
      (
        chrome as unknown as {
          developerPrivate: { updateProfileConfiguration: (c: object) => Promise<void> };
        }
      ).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }),
    );

    writeFileSync(manifestPath, current);
    await worker.evaluate(() => chrome.runtime.reload()).catch(() => undefined);

    const page = await context.newPage();
    const url = `chrome-extension://${id}/sidepanel.html`;
    await expect
      .poll(() => page.goto(url).then(Boolean, () => false), { timeout: 15_000 })
      .toBe(true);
    await expect
      .poll(() => page.evaluate(() => chrome.storage.local.get('arcline:updateNotice')))
      .toEqual({ 'arcline:updateNotice': true });
    const bound = await page.evaluate(async () =>
      Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name, c.shortcut ?? ''])),
    );
    expect(bound['toggle-pin']).toMatch(/^(⌃⇧D|Alt\+Shift\+D)$/);
    expect(bound['open-tab-switcher']).toMatch(/^(⌃Q|Ctrl\+Q)$/);
    expect(bound['next-space']).toBe('');
    expect(bound['previous-space']).toBe('');
    await expect(page.getByTestId('update-notice')).toBeVisible();
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
