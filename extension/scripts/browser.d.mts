export interface LaunchChoice {
  browserLabel: string;
  executablePath?: string;
  channel?: string;
}

export const MAC_BRAVE_PATH: string;
export function resolveBrowserChoice(): LaunchChoice;
export function waitForArclineWorker(
  context: import('@playwright/test').BrowserContext,
  options?: { previous?: import('@playwright/test').Worker; timeout?: number },
): Promise<import('@playwright/test').Worker>;
export function extensionArgs(distDir: string, options: { brave: boolean }): string[];
export function extensionContextOptions(
  distDir: string,
  options?: { headed?: boolean; extraArgs?: string[] },
): {
  executablePath?: string;
  channel?: string;
  headless: false;
  ignoreDefaultArgs: string[];
  args: string[];
};
