import { existsSync } from 'node:fs';

/** How the scripts and E2E tests start a browser with the built extension. */
export const MAC_BRAVE_PATH = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';

const QUIET_BRAVE_ARGS = [
  '--disable-brave-update',
  '--disable-features=BraveRewards,BraveWallet,BraveNews,BraveVPN',
];

/**
 * ARCLINE_BROWSER=chromium picks Playwright's Chromium, ARCLINE_BROWSER_PATH another binary;
 * otherwise the installed Brave, or Chromium where there is none.
 */
export function resolveBrowserChoice() {
  const chromium = { browserLabel: 'playwright-chromium', channel: 'chromium' };
  if (process.env.ARCLINE_BROWSER?.toLowerCase() === 'chromium') return chromium;
  const custom = process.env.ARCLINE_BROWSER_PATH;
  if (custom) {
    if (!existsSync(custom)) throw new Error(`ARCLINE_BROWSER_PATH not found: ${custom}`);
    return { browserLabel: 'custom', executablePath: custom };
  }
  if (existsSync(MAC_BRAVE_PATH))
    return { browserLabel: 'brave-local', executablePath: MAC_BRAVE_PATH };
  if (process.env.ARCLINE_BROWSER?.toLowerCase() === 'brave') {
    throw new Error('Brave not found. Set ARCLINE_BROWSER_PATH to its executable.');
  }
  return chromium;
}

/** Chromium components can also start a chrome-extension://…/background.js worker first. */
export async function waitForArclineWorker(context, { previous, timeout = 15_000 } = {}) {
  const end = Date.now() + timeout;
  let candidates = 0;
  do {
    const workers = context.serviceWorkers().filter((worker) => {
      if (previous && (worker === previous || worker.url() !== previous.url())) return false;
      return /^chrome-extension:\/\/[a-p]{32}\/background\.js$/.test(worker.url());
    });
    candidates = Math.max(candidates, workers.length);
    for (const worker of workers) {
      const matches = await worker
        .evaluate(() => {
          const manifest = chrome.runtime?.getManifest?.();
          return (
            manifest?.name === 'Arcline' &&
            manifest.background?.service_worker === 'background.js' &&
            manifest.side_panel?.default_path === 'sidepanel.html' &&
            Boolean(chrome.storage?.local)
          );
        })
        .catch(() => false);
      if (matches) return worker;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < end);
  throw new Error(
    `Arcline service worker missing ${previous ? 'after reload' : 'at startup'} after ${timeout}ms (${candidates} candidates)`,
  );
}

/** Flags that load the extension in `distDir` into a clean profile. */
export function extensionArgs(distDir, { brave }) {
  return [
    `--load-extension=${distDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--use-mock-keychain',
    '--password-store=basic',
    ...(brave ? QUIET_BRAVE_ARGS : []),
  ];
}

/** `launchPersistentContext` options for a Playwright browser with only that extension. */
export function extensionContextOptions(distDir, { headed = false, extraArgs = [] } = {}) {
  const { browserLabel, executablePath, channel } = resolveBrowserChoice();
  return {
    executablePath,
    channel,
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      ...(headed ? [] : ['--headless=new']),
      `--disable-extensions-except=${distDir}`,
      ...extensionArgs(distDir, { brave: browserLabel === 'brave-local' }),
      ...extraArgs,
    ],
  };
}
