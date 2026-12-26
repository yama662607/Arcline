import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, launchExtensionContext, startTestServer, test } from './fixtures';

test.describe('MV3 resilience, restart recovery & native Side Panel auto-fallback', () => {
  test('recovers cleanly after forced Service Worker termination and expired OOPIF frame token', async ({
    arcline,
  }) => {
    await arcline.setSettings({
      edgeHoverEnabled: true,
      edgeTriggerWidthPx: 6,
      edgeOpenDelayMs: 30,
      edgeCloseDelayMs: 120,
    });

    // 1. Kill MV3 Service Worker via CDP and verify UI command wakes it cleanly
    const panel = await arcline.openPanel();
    await panel.getByRole('button', { name: '新しいSpaceを作成' }).click();
    await panel.getByLabel('Space 名').fill('SW-Resilience');
    await panel.getByRole('button', { name: '作成', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Space: SW-Resilience' })).toBeVisible();

    const cdp = await arcline.context.newCDPSession(panel);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await panel.waitForTimeout(250);

    await panel.getByRole('button', { name: '新しいフォルダ' }).click();
    const renameInput = panel.locator('main input');
    await expect(renameInput).toHaveValue('New Folder');
    await renameInput.press('Enter');
    await expect(panel.getByText('New Folder')).toBeVisible();
    await panel.close();

    // 2. Overlay iframe recovers from a failed frame auth handshake by remounting with a fresh token
    const page = await arcline.context.newPage();
    await page.goto(`${arcline.serverUrl}/normal`);
    await expect
      .poll(() => page.evaluate(() => Boolean(document.getElementById('arcline-overlay-host'))))
      .toBe(true);

    await page.mouse.move(2, 300);
    const sidebarFrame = page.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(sidebarFrame.locator('.arcline-shell')).toBeVisible();

    await page.evaluate(() => {
      const iframe = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector<HTMLIFrameElement>('iframe[title="Arcline Sidebar"]');
      if (iframe) (iframe as HTMLIFrameElement & { __arclineOld?: boolean }).__arclineOld = true;
    });
    const extFrame = page.frames().find((f) => f.url().includes('/sidepanel.html?mode=overlay'));
    expect(extFrame).toBeTruthy();
    await extFrame?.evaluate(() => {
      window.parent.postMessage({ type: 'arcline:overlay-auth-failed' }, '*');
    });

    await expect
      .poll(() =>
        page.evaluate(() => {
          const iframe = document
            .getElementById('arcline-overlay-host')
            ?.shadowRoot?.querySelector<HTMLIFrameElement>('iframe[title="Arcline Sidebar"]');
          return Boolean(
            iframe && !(iframe as HTMLIFrameElement & { __arclineOld?: boolean }).__arclineOld,
          );
        }),
      )
      .toBe(true);
    await expect(sidebarFrame.locator('.arcline-shell')).toBeVisible({ timeout: 5000 });
  });

  test('Tab Switcher MRU order survives a Service Worker restart', async ({ arcline }) => {
    const pages = new Map<string, import('@playwright/test').Page>();
    for (const name of ['alpha', 'beta', 'gamma']) {
      const p = await arcline.context.newPage();
      await p.goto(`${arcline.serverUrl}/page/${name}`);
      pages.set(name, p);
    }
    const tabIdOf = async (name: string) =>
      arcline.worker.evaluate(async (n) => {
        const tabs = await chrome.tabs.query({});
        return tabs.find((t) => t.url?.includes(`/page/${n}`))?.id ?? -1;
      }, name);
    const ids = {
      alpha: await tabIdOf('alpha'),
      beta: await tabIdOf('beta'),
      gamma: await tabIdOf('gamma'),
    };

    // MRU after these activations: beta, gamma, alpha (differs from tab-strip order alpha, beta, gamma)
    for (const name of ['alpha', 'gamma', 'beta'] as const) {
      await arcline.worker.evaluate((id) => chrome.tabs.update(id, { active: true }), ids[name]);
      await pages.get(name)?.bringToFront();
      await pages.get(name)?.waitForTimeout(60);
    }

    // Terminate the worker: in-memory MRU is lost and must be rebuilt from tab.lastAccessed
    type Marked = { arclineTestBeforeStop?: boolean };
    await arcline.worker.evaluate(() => {
      (globalThis as Marked).arclineTestBeforeStop = true;
    });
    const beta = pages.get('beta');
    if (!beta) throw new Error('beta page missing');
    const cdp = await arcline.context.newCDPSession(beta);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await beta.waitForTimeout(250);
    // The hotkey wakes the worker in real use; here CDP does, then the test presses it.
    await cdp.send('ServiceWorker.startWorker', {
      scopeURL: `chrome-extension://${arcline.extensionId}/`,
    });
    // Playwright's handle follows the restarted worker; wait until its script has run.
    await expect
      .poll(() =>
        arcline.worker
          .evaluate(
            () =>
              typeof (globalThis as { arclineTabSwitcherCommand?: unknown })
                .arclineTabSwitcherCommand,
          )
          .catch(() => 'not running'),
      )
      .toBe('function');
    // A worker that never stopped would still have the in-memory MRU and pass for the wrong reason.
    expect(
      await arcline.worker.evaluate(() => (globalThis as Marked).arclineTestBeforeStop),
    ).toBeUndefined();

    await beta.keyboard.down('Control');
    await arcline.pressSwitcherHotkey();
    const switcherFrame = () => beta.frames().find((f) => f.url().includes('/tab-switcher.html'));
    await expect.poll(() => Boolean(switcherFrame()), { timeout: 5_000 }).toBe(true);
    const switcher = switcherFrame();
    if (!switcher) throw new Error('switcher frame missing');
    await expect(switcher.locator('.row.recent [role="option"]').first()).toBeVisible();
    const order = await switcher
      .locator('.row.recent [role="option"]')
      .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-tab-id'))));
    await beta.keyboard.press('Escape');
    await beta.keyboard.up('Control');
    expect(order.slice(0, 3)).toEqual([ids.beta, ids.gamma, ids.alpha]);
    // Escape closes the switcher without switching.
    await expect.poll(() => Boolean(switcherFrame())).toBe(false);
    expect(
      await arcline.worker.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return t?.url ?? '';
      }),
    ).toContain('/page/beta');
  });

  test('persistent profile browser restart preserves bookmarks with zero duplicates', async () => {
    const server = await startTestServer();
    const profileDir = mkdtempSync(join(tmpdir(), 'arcline-restart-'));
    mkdirSync(join(profileDir, 'Default'), { recursive: true });
    writeFileSync(
      join(profileDir, 'Default/Preferences'),
      JSON.stringify({ session: { restore_on_startup: 1 } }),
      'utf-8',
    );

    try {
      // Session 1: Create Space
      const s1 = await launchExtensionContext(profileDir);
      try {
        const winId = await s1.worker.evaluate(
          async () => (await chrome.windows.getLastFocused()).id ?? 1,
        );
        const tab = await s1.context.newPage();
        await tab.goto(`${server.url}/page/persist`);
        const panel = await s1.context.newPage();
        await panel.goto(`chrome-extension://${s1.extensionId}/sidepanel.html?windowId=${winId}`);
        await panel.locator('[data-arcline-ready="true"]').waitFor({ state: 'visible' });

        await panel.getByRole('button', { name: '新しいSpaceを作成' }).click();
        await panel.getByLabel('Space 名').fill('Restarted');
        await panel.getByRole('button', { name: '作成', exact: true }).click();
        await expect(panel.getByRole('button', { name: 'Space: Restarted' })).toBeVisible();
        // The UI can update optimistically; check the actual bookmark before restarting.
        await expect
          .poll(() =>
            s1.worker.evaluate(async () => {
              const matches = await chrome.bookmarks.search({ title: 'Restarted' });
              return matches.filter((n) => !n.url).length;
            }),
          )
          .toBe(1);
      } finally {
        await s1.context.close();
      }

      // Session 2: Relaunch same profile with --restore-last-session
      const s2 = await launchExtensionContext(profileDir, ['--restore-last-session']);
      try {
        const counts = await s2.worker.evaluate(async () => {
          const tree = await chrome.bookmarks.getTree();
          const root = tree[0]?.children?.[1];
          const arclineFolders = (root?.children ?? []).filter((n) => n.title === 'Arcline');
          const children = arclineFolders[0]?.children ?? [];
          return {
            arclineRootCount: arclineFolders.length,
            favCount: children.filter((c) => c.title === 'Favorites').length,
            restartedCount: children.filter((c) => c.title === 'Restarted').length,
          };
        });

        expect(counts).toEqual({ arclineRootCount: 1, favCount: 1, restartedCount: 1 });
      } finally {
        await s2.context.close();
      }
    } finally {
      await server.close();
      rmSync(profileDir, { recursive: true, force: true });
    }
  });

  test('auto-fallback native Side Panel on restricted page closes and returns to floating overlay', async ({
    arcline,
  }) => {
    await arcline.setSettings({
      edgeHoverEnabled: true,
      edgeTriggerWidthPx: 6,
      edgeOpenDelayMs: 30,
      edgeCloseDelayMs: 120,
    });

    const tabA = await arcline.context.newPage();
    await tabA.goto(`${arcline.serverUrl}/page/return-target`);
    const tabB = await arcline.context.newPage();
    await tabB.goto('chrome://version');
    await tabA.bringToFront();
    await expect
      .poll(() => tabA.evaluate(() => Boolean(document.getElementById('arcline-overlay-host'))))
      .toBe(true);

    // Open floating overlay on tabA and click the restricted chrome://version tab inside it
    await tabA.mouse.move(2, 300);
    const frameA = tabA.frameLocator('#arcline-overlay-host iframe[title="Arcline Sidebar"]');
    await expect(frameA.locator('[data-arcline-ready="true"]')).toBeVisible();
    // Retain the original transition settling interval: visibility alone does not establish click readiness.
    await tabA.waitForTimeout(240);
    const versionRow = frameA.locator('button[title*="version" i]').first();
    await expect(versionRow).toBeVisible({ timeout: 5000 });
    await versionRow.click();

    // Native Side Panel opens in auto-fallback mode on the restricted page
    await expect
      .poll(async () => {
        const res = await arcline.worker.evaluate(() =>
          chrome.storage.session.get('arcline:sidePanelMode'),
        );
        return res['arcline:sidePanelMode'];
      })
      .toBe('auto-fallback');

    // Return to tabA (normal HTTP page) -> auto-fallback Side Panel closes and restores floating overlay
    await tabA.bringToFront();
    await expect
      .poll(async () => {
        const res = await arcline.worker.evaluate(() =>
          chrome.storage.session.get('arcline:sidePanelMode'),
        );
        return res['arcline:sidePanelMode'];
      })
      .toBe('closed');

    await expect
      .poll(() =>
        tabA.evaluate(() =>
          Boolean(
            document
              .getElementById('arcline-overlay-host')
              ?.shadowRoot?.querySelector('[data-arcline-panel]')
              ?.classList.contains('open'),
          ),
        ),
      )
      .toBe(true);
  });
});
