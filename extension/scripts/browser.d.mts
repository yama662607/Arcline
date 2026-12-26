export interface LaunchChoice {
  browserLabel: string;
  executablePath?: string;
  channel?: string;
}

export const MAC_BRAVE_PATH: string;
export function resolveBrowserChoice(): LaunchChoice;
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
