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
  if (custom && existsSync(custom)) return { browserLabel: 'custom', executablePath: custom };
  if (existsSync(MAC_BRAVE_PATH))
    return { browserLabel: 'brave-local', executablePath: MAC_BRAVE_PATH };
  return chromium;
}

/** Flags that load the extension in `distDir` into a clean profile. */
export function extensionArgs(distDir, { brave }) {
  return [
    `--load-extension=${distDir}`,
    '--no-first-run',
    '--no-default-browser-check',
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
