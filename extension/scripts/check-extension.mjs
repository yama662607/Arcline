import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { extensionContextOptions, resolveBrowserChoice, waitForArclineWorker } from './browser.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXTENSION_ROOT = resolve(__dirname, '..');
const DIST_DIR = resolve(EXTENSION_ROOT, 'dist');
const REPORT_DIR = resolve(EXTENSION_ROOT, 'test-results/extension-check');

async function startMiniServer() {
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(
      '<!doctype html><html><head><title>Arcline Check Page</title></head><body><h1>Check</h1></body></html>',
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((r) => server.close(r)),
  };
}

async function main() {
  if (!existsSync(join(DIST_DIR, 'manifest.json'))) {
    console.error(
      `[check-extension] Missing ${DIST_DIR}/manifest.json. Run 'scripts/build.sh' first.`,
    );
    process.exit(1);
  }

  mkdirSync(REPORT_DIR, { recursive: true });
  const userDataDir = mkdtempSync(join(tmpdir(), 'arcline-diag-'));
  let server;
  let context;

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  let manifestErrors = [];
  let runtimeErrors = [];
  let reloadCount = 0;

  const attachLoggers = (page, label) => {
    page.on('pageerror', (err) => pageErrors.push({ page: label, message: err.message }));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push({ page: label, text: msg.text() });
      else if (msg.type() === 'warning') consoleWarnings.push({ page: label, text: msg.text() });
    });
  };

  try {
    server = await startMiniServer();
    context = await chromium.launchPersistentContext(userDataDir, {
      ...extensionContextOptions(DIST_DIR),
      viewport: { width: 1280, height: 800 },
    });

    let worker = await waitForArclineWorker(context);
    const extensionId = new URL(worker.url()).host;

    // 1. Open chrome://extensions/ and enable Developer Mode + errorCollection
    const extPage = await context.newPage();
    await extPage.goto('chrome://extensions/');
    await extPage.evaluate(async (id) => {
      if (!chrome.developerPrivate) return;
      await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
      await chrome.developerPrivate.updateExtensionConfiguration({
        extensionId: id,
        errorCollection: true,
      });
    }, extensionId);

    // 2. Exercise Side Panel page
    const winId = await worker.evaluate(
      async () => (await chrome.windows.getLastFocused()).id ?? 1,
    );
    const checkPanel = async () => {
      const panel = await context.newPage();
      attachLoggers(panel, 'sidepanel');
      await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?windowId=${winId}`);
      await panel
        .locator('[data-arcline-ready="true"]')
        .waitFor({ state: 'visible', timeout: 10_000 });
    };
    await checkPanel();

    // 3. Exercise left-edge hover overlay on real HTTP page
    const webPage = await context.newPage();
    attachLoggers(webPage, 'webpage');
    await webPage.goto(server.url);
    await webPage
      .locator('#arcline-overlay-host [data-arcline-edge]')
      .waitFor({ state: 'visible' });
    await webPage.mouse.move(2, 300);
    await webPage
      .frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]')
      .locator('[data-arcline-ready="true"]')
      .waitFor({ state: 'visible', timeout: 10_000 });
    await webPage.mouse.move(600, 300);
    await webPage
      .locator('#arcline-overlay-host [data-arcline-panel]')
      .waitFor({ state: 'hidden', timeout: 10_000 });

    // 4. Perform 2 live reload cycles via chrome.developerPrivate.reload
    for (let i = 0; i < 2; i++) {
      const reloaded = await extPage.evaluate(async (id) => {
        if (!chrome.developerPrivate?.reload) return false;
        await chrome.developerPrivate.reload(id, { failQuietly: true });
        return true;
      }, extensionId);
      if (reloaded) {
        worker = await waitForArclineWorker(context, { previous: worker });
        await checkPanel();
        // Keep the observation window for late manifest/runtime errors after each reload.
        await extPage.waitForTimeout(500);
        reloadCount += 1;
      }
    }

    // 5. Collect chrome.developerPrivate manifestErrors & runtimeErrors
    const extInfo = await extPage.evaluate(async (id) => {
      if (!chrome.developerPrivate?.getExtensionInfo) return null;
      const info = await chrome.developerPrivate.getExtensionInfo(id);
      return {
        name: info.name,
        version: info.version,
        manifestErrors: info.manifestErrors ?? [],
        runtimeErrors: info.runtimeErrors ?? [],
      };
    }, extensionId);

    if (extInfo) {
      manifestErrors = extInfo.manifestErrors;
      runtimeErrors = extInfo.runtimeErrors;
    }

    const report = {
      browser: resolveBrowserChoice().browserLabel,
      extensionId,
      reloadCount,
      manifestErrors,
      runtimeErrors,
      consoleErrors,
      consoleWarnings,
      pageErrors,
      ok:
        reloadCount === 2 &&
        extInfo !== null &&
        manifestErrors.length === 0 &&
        runtimeErrors.length === 0 &&
        consoleErrors.length === 0 &&
        pageErrors.length === 0,
    };

    writeFileSync(join(REPORT_DIR, 'report.json'), JSON.stringify(report, null, 2), 'utf-8');
    console.log(JSON.stringify(report, null, 2));

    if (!report.ok) {
      process.exitCode = 1;
    }
  } finally {
    try {
      await context?.close();
      rmSync(userDataDir, { recursive: true, force: true });
    } finally {
      await server?.close();
    }
  }
}

main().catch((err) => {
  console.error('[check-extension] Fatal error:', err);
  process.exit(1);
});
