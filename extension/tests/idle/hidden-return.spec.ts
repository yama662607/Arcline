import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { extensionContextOptions, waitForArclineWorker } from '../../scripts/browser.mjs';
import { DIST_DIR } from '../e2e/fixtures';

interface ReturnTrace {
  removedAt?: number;
  shownAt?: number;
  finished?: boolean;
  samples: string[];
}
type TracedWindow = Window & { idleTrace?: ReturnTrace; readyAt?: number };

test('a hidden dock lives three minutes and returns without an empty frame or a page shift', async () => {
  const options = extensionContextOptions(DIST_DIR);
  const profile = mkdtempSync(join(tmpdir(), 'arcline-hidden-return-'));
  // Playwright's default focus emulation can leave a background page visible. Attach
  // without overrides and verify document.hidden before measuring the real timer.
  const child = spawn(
    options.executablePath ?? chromium.executablePath(),
    [
      ...options.args,
      '--disable-background-networking',
      '--disable-sync',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--window-size=1280,840',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let startupError: Error | undefined;
  child.once('error', (error) => {
    startupError = error;
  });
  const exited = new Promise<void>((resolve) => child.once('close', () => resolve()));
  try {
    const port = () => {
      if (startupError) throw startupError;
      if (child.exitCode !== null)
        throw new Error(`Browser exited during startup (${child.exitCode})`);
      try {
        return Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      } catch {
        return 0;
      }
    };
    await expect.poll(port, { timeout: 15_000 }).toBeGreaterThan(0);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port()}`, {
      noDefaults: true,
      timeout: 10_000,
    });
    const [context] = browser.contexts();
    if (!context) throw new Error('No default context');
    // Measure the new sidebar document independently of its cross-origin host. The
    // first visible frame must already contain the rendered shell.
    await context.addInitScript(() => {
      if (location.pathname !== '/sidepanel.html') return;
      const observer = new MutationObserver(() => {
        if (!document.querySelector('[data-arcline-ready="true"]')) return;
        (window as TracedWindow).readyAt = performance.timeOrigin + performance.now();
        observer.disconnect();
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true });
    });
    const worker = await waitForArclineWorker(context);
    await worker.evaluate(() =>
      chrome.storage.local.set({
        'arcline:onboardingSeen': true,
        'arcline:settings': { sidebarDocked: true, overlayWidthPx: 280, switcherPreviews: false },
      }),
    );
    const page = await context.newPage();
    await page.route('https://idle.invalid/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Idle</title><body style="margin:0">Return</body>',
      }),
    );
    await page.goto('https://idle.invalid/');
    await page.bringToFront();
    const frames = page.locator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    const ready = frames.contentFrame().locator('[data-arcline-ready="true"]');
    await expect(ready).toBeVisible();
    await expect(frames).toHaveCSS('opacity', '1');
    const readyAt = () => ready.evaluate(() => (window as TracedWindow).readyAt);
    const initialReady = await readyAt();
    expect(initialReady).toBeDefined();
    await page.evaluate(() => {
      const root = document.querySelector('#arcline-overlay-host')?.shadowRoot;
      const original = root?.querySelector('iframe');
      if (!original || !root || document.hidden)
        throw new Error('Missing initial foreground sidebar');
      let hiddenAt: number | undefined;
      const trace: ReturnTrace = { samples: [] };
      (window as TracedWindow).idleTrace = trace;
      const observer = new MutationObserver(() => {
        if (original.isConnected) return;
        trace.removedAt = hiddenAt === undefined ? -1 : performance.now() - hiddenAt;
        observer.disconnect();
      });
      observer.observe(root, { subtree: true, childList: true });
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden) {
            hiddenAt = performance.now();
            return;
          }
          const sample = () => {
            const frame = root.querySelector('iframe');
            const opacity = frame ? getComputedStyle(frame).opacity : 'absent';
            if (opacity === '1') trace.shownAt ??= performance.timeOrigin + performance.now();
            const state = [
              Math.round(document.body.getBoundingClientRect().left),
              getComputedStyle(document.body).opacity,
              opacity,
            ].join('/');
            if (trace.samples.at(-1) !== state) trace.samples.push(state);
            if (!trace.finished) requestAnimationFrame(sample);
          };
          sample();
        },
        { capture: true },
      );
    });
    const other = await context.newPage();
    await other.bringToFront();
    await expect.poll(() => page.evaluate(() => document.hidden)).toBe(true);
    const removal = () => page.evaluate(() => (window as TracedWindow).idleTrace?.removedAt);
    await expect.poll(removal, { timeout: 195_000, intervals: [100, 1000, 3000] }).toBeDefined();
    const elapsed = await removal();
    expect(elapsed).toBeGreaterThanOrEqual(180_000);
    await expect(frames).toHaveCount(0);
    expect(await page.evaluate(() => document.hidden)).toBe(true);
    await page.bringToFront();
    await expect(ready).toBeVisible();
    await expect(frames).toHaveCount(1);
    await expect(frames).toHaveCSS('opacity', '1');
    const mountedAt = await readyAt();
    expect(mountedAt).toBeGreaterThan(initialReady ?? Infinity);
    const { samples, shownAt } = await page.evaluate(async () => {
      const trace = (window as TracedWindow).idleTrace;
      if (!trace) throw new Error('Missing return trace');
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      trace.finished = true;
      return trace;
    });
    expect(shownAt).toBeGreaterThanOrEqual(mountedAt ?? Infinity);
    expect(samples[0]).toMatch(/^280\/1\/(0|absent)$/);
    expect(samples.at(-1)).toBe('280/1/1');
    expect(samples.every((s) => s.startsWith('280/1/'))).toBe(true);
    expect(samples.indexOf('280/1/1')).toBe(samples.length - 1);
    console.log(
      `Removed at ${elapsed} ms. Page left/body opacity/frame opacity ${samples.join(' → ')}`,
    );
  } finally {
    // The DevTools endpoint and temporary profile belong only to this child.
    child.kill('SIGTERM');
    const force = setTimeout(() => child.kill('SIGKILL'), 4000);
    await exited;
    clearTimeout(force);
    rmSync(profile, { recursive: true, force: true });
  }
});
