import assert from 'node:assert/strict';
import test from 'node:test';
import * as browser from '../../extension/scripts/browser.mjs';

const worker = (letter, inspect) => ({
  url: () => `chrome-extension://${letter.repeat(32)}/background.js`,
  evaluate: inspect,
});

test('worker search waits for Arcline even if another extension also uses background.js', async () => {
  const inspect = (name) => async (evaluate) => {
    const manifest = {
      name,
      background: { service_worker: 'background.js' },
      side_panel: { default_path: 'sidepanel.html' },
    };
    globalThis.chrome = { runtime: { getManifest: () => manifest }, storage: { local: {} } };
    try {
      return evaluate();
    } finally {
      delete globalThis.chrome;
    }
  };
  const other = worker('a', inspect('Other'));
  const stale = worker('b', async () => {
    throw new Error('worker stopped');
  });
  const extension = worker('c', inspect('Arcline'));
  let reads = 0;
  const context = {
    serviceWorkers: () => (++reads === 1 ? [other, stale] : [other, stale, extension]),
  };
  assert.equal(await browser.waitForArclineWorker(context, { timeout: 1000 }), extension);
});

test('reload must replace the worker while keeping the extension ID', async () => {
  const stale = worker('a', async () => true);
  const wrong = worker('b', async () => true);
  const live = worker('a', async () => true);
  const context = { serviceWorkers: () => [stale, wrong, live] };
  assert.equal(
    await browser.waitForArclineWorker(context, { previous: stale, timeout: 1000 }),
    live,
  );
  await assert.rejects(
    browser.waitForArclineWorker(
      { serviceWorkers: () => [stale, wrong] },
      { previous: stale, timeout: 60 },
    ),
    /Arcline.*worker/,
  );
});

test('an unresponsive worker cannot delay a later match or defeat the timeout', {
  timeout: 1500,
}, async () => {
  let inspections = 0;
  const stalled = worker('a', () => {
    inspections++;
    return new Promise(() => {});
  });
  const extension = worker('b', async () => true);
  let reads = 0;
  const context = {
    serviceWorkers: () => (++reads === 1 ? [stalled] : [stalled, extension]),
  };
  assert.equal(await browser.waitForArclineWorker(context, { timeout: 500 }), extension);
  assert.equal(inspections, 1);
  await assert.rejects(
    browser.waitForArclineWorker({ serviceWorkers: () => [stalled] }, { timeout: 80 }),
    /missing at startup after 80ms \(1 candidates\)/,
  );
});

test('explicit missing browser paths fail before launching a fallback', () => {
  const old = {
    ARCLINE_BROWSER: process.env.ARCLINE_BROWSER,
    ARCLINE_BROWSER_PATH: process.env.ARCLINE_BROWSER_PATH,
  };
  try {
    process.env.ARCLINE_BROWSER = 'brave';
    process.env.ARCLINE_BROWSER_PATH = '/no/arcline/test/browser';
    assert.throws(() => browser.resolveBrowserChoice(), /ARCLINE_BROWSER_PATH/);
    process.env.ARCLINE_BROWSER = 'chromium';
    assert.equal(browser.resolveBrowserChoice().browserLabel, 'playwright-chromium');
    const { args } = browser.extensionContextOptions('/tmp/extension');
    for (const flag of ['--headless=new', '--use-mock-keychain', '--password-store=basic']) {
      assert.ok(args.includes(flag), flag);
    }
  } finally {
    for (const key of ['ARCLINE_BROWSER', 'ARCLINE_BROWSER_PATH']) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
});
