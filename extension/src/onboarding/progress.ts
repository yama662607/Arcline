import type { TriggerCommand } from '../core/browser-commands';
import { debugWarn } from '../shared/debug-log';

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
