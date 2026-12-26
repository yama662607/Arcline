import type { BrowserCommand, TriggerCommand } from '../core/browser-commands';
import { debugWarn } from '../core/debug-log';
import { isMacUserAgent } from '../core/platform';

export const ONBOARDING_COMPLETED_KEY = 'arcline:onboardingCompleted';
/** Where the guide was left, so a reload or a reopened guide carries on there. */
export const ONBOARDING_PROGRESS_KEY = 'arcline:onboardingProgress';
/** The Spaces step's practice (start Space, what was done); session-only, like the active Space. */
export const ONBOARDING_SPACES_KEY = 'arcline:onboardingSpaces';

export interface OnboardingProgress {
  step: string;
  usedArc: boolean | null;
}

export async function readProgress(): Promise<OnboardingProgress | null> {
  try {
    const res = await chrome.storage.local.get(ONBOARDING_PROGRESS_KEY);
    const value = res[ONBOARDING_PROGRESS_KEY] as Partial<OnboardingProgress> | undefined;
    if (typeof value?.step !== 'string') return null;
    return { step: value.step, usedArc: typeof value.usedArc === 'boolean' ? value.usedArc : null };
  } catch {
    return null;
  }
}

export function saveProgress(progress: OnboardingProgress): void {
  chrome.storage.local
    .set({ [ONBOARDING_PROGRESS_KEY]: progress })
    .catch(debugWarn('onboarding: save progress'));
}

export type HostPlatform = 'mac' | 'windows' | 'linux';
export type ArcPathOs = 'mac' | 'windows';

export const ARC_SIDEBAR_PATHS: Record<ArcPathOs, string> = {
  mac: '~/Library/Application Support/Arc/StorableSidebar.json',
  windows:
    '%LOCALAPPDATA%\\Packages\\TheBrowserCompany.Arc_ttt1ap7aakyb4\\LocalCache\\Local\\Arc\\StorableSidebar.json',
};

export const SHORTCUTS_URL = 'chrome://extensions/shortcuts';
export const BRAVE_SHORTCUTS_URL = 'brave://settings/system/shortcuts';
export const BRAVE_EXT_SHORTCUTS_URL = 'brave://extensions/shortcuts';
export const BRAVE_APPEARANCE_URL = 'brave://settings/appearance';

const REPO = 'https://github.com/yama662607/Arcline';
export const FEEDBACK_FORM_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform';
/** The in-extension guide; `section` jumps to one of its headings (e.g. "tools"). */
export function guideUrl(section?: string): string {
  const base = chrome.runtime?.getURL?.('guide.html') ?? 'guide.html';
  return section ? `${base}#${section}` : base;
}
/** GitHub docs for the companion tools, in the reader's language. */
export const DOC_LINKS = {
  ai: {
    en: `${REPO}#ai-integration-cli-arcline--agent-skill`,
    ja: `${REPO}/blob/main/README.ja.md#ai-連携-cli--専用-skill`,
  },
  raycast: {
    en: `${REPO}/tree/main/integrations/raycast#readme`,
    ja: `${REPO}/tree/main/integrations/raycast#japanese`,
  },
} as const;

interface BraveNavigator extends Navigator {
  brave?: { isBrave?: () => Promise<boolean> };
}

export function detectPlatform(): HostPlatform {
  const ua = `${navigator.userAgent} ${navigator.platform}`;
  if (isMacUserAgent(ua)) return 'mac';
  if (/Win32|Win64|Windows|WOW64/i.test(ua)) return 'windows';
  return 'linux';
}

export function isMacPlatform(): boolean {
  return detectPlatform() === 'mac';
}

export function defaultArcPathOs(): ArcPathOs {
  return detectPlatform() === 'windows' ? 'windows' : 'mac';
}

/** Key caps for opening a new tab (the default Command Bar trigger). */
export function newTabKeys(mac: boolean): string[] {
  return mac ? ['⌘', 'T'] : ['Ctrl', 'T'];
}

const MAC_MODIFIERS = new Set(['⌃', '⌥', '⇧', '⌘']);

/**
 * Splits a `chrome.commands` shortcut into key caps.
 * macOS reports symbols ("⌃G", "⇧⌘S"); other platforms report "Alt+Shift+B".
 */
export function shortcutToKeys(shortcut: string): string[] {
  if (!shortcut) return [];
  if (shortcut.includes('+')) return shortcut.split('+').filter(Boolean);
  const keys: string[] = [];
  let rest = shortcut;
  while (rest && MAC_MODIFIERS.has(rest[0] ?? '')) {
    keys.push(rest[0] ?? '');
    rest = rest.slice(1);
  }
  if (rest) keys.push(rest);
  return keys;
}

/**
 * The shortcut actually bound to a manifest command. Reading it (instead of hard-coding the
 * suggested key) stays correct when another extension took the key or the user rebound it.
 * Resolves to [] when the command has no shortcut.
 */
export async function getCommandKeys(name: BrowserCommand): Promise<string[]> {
  try {
    const commands = await chrome.commands.getAll();
    return shortcutToKeys(commands.find((c) => c.name === name)?.shortcut ?? '');
  } catch {
    return [];
  }
}

export async function detectBrave(): Promise<boolean> {
  try {
    const result = await (navigator as BraveNavigator).brave?.isBrave?.();
    return result === true;
  } catch {
    return false;
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens a browser-internal page (brave://, chrome://). Anchors can't link to these from an
 * extension page, so use chrome.tabs. Returns false when the tab could not be created.
 */
export async function openBrowserPage(url: string): Promise<boolean> {
  try {
    // Opened from this tab: closing the settings page comes back to the guide, even with the tab
    // bar hidden (the Brave step hides it).
    const own = await chrome.tabs.getCurrent().catch(() => undefined);
    await chrome.tabs.create(own?.id === undefined ? { url } : { url, openerTabId: own.id });
    return true;
  } catch {
    return false;
  }
}

/** Asks the background to open the real Command Bar (same path as the keyboard shortcut). */
export async function openRealCommandBar(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({
      arclineTriggerCommand: 'open-command-bar' satisfies TriggerCommand,
    });
  } catch {
    await chrome.tabs.create({}).catch(debugWarn('onboarding: tabs.create'));
  }
}

/** Marks the guide as completed, then closes this tab. */
export async function finishOnboarding(): Promise<void> {
  try {
    await chrome.storage.local.set({ [ONBOARDING_COMPLETED_KEY]: true });
    // Opening the guide again later starts from the beginning.
    await chrome.storage.local.remove(ONBOARDING_PROGRESS_KEY);
    await chrome.storage.session.remove(ONBOARDING_SPACES_KEY);
  } catch {
    /* closing still makes sense even if storage failed */
  }
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.id !== undefined) {
      // The last tab of its window: closing it would close the window, which looks like a crash.
      const siblings = await chrome.tabs.query({ windowId: tab.windowId });
      if (siblings.length <= 1) await chrome.tabs.create({ windowId: tab.windowId });
      await chrome.tabs.remove(tab.id);
      return;
    }
  } catch {
    /* fall through to window.close */
  }
  window.close();
}
