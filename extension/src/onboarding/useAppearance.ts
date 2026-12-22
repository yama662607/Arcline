import { useEffect, useState } from 'react';
import { STORAGE_KEYS, storage } from '../background/storage';
import { debugWarn } from '../core/debug-log';
import { DEFAULT_SETTINGS } from '../core/settings';
import type { ThemeMode } from '../core/types';
import { resolveColorScheme, useRootSpaceHue, useSystemDark } from '../shared/appearance';

export type StepId =
  | 'welcome'
  | 'import'
  | 'edge'
  | 'spaces'
  | 'shortcut'
  | 'command'
  | 'switcher'
  | 'brave'
  | 'done';

/** Per-step hue so the background drifts gently. Cool/calm hues only — no reds that read as warnings. */
const STEP_HUES: Record<StepId, number> = {
  welcome: 235,
  import: 170,
  edge: 275,
  spaces: 250,
  shortcut: 230,
  command: 255,
  switcher: 290,
  brave: 205,
  done: 150,
};

export function hueForStep(step: StepId): number {
  return STEP_HUES[step];
}

/**
 * Keeps `settings.theme` live (read-only here; changed in Settings), resolves it against `prefers-color-scheme`, and reflects the
 * result on <html data-theme> so the shared Space theme tokens (light-dark()) follow it.
 */
export function useAppearance(step: StepId) {
  const [theme, setThemeState] = useState<ThemeMode>(DEFAULT_SETTINGS.theme);
  const systemDark = useSystemDark();

  useEffect(() => {
    let active = true;
    const sync = () => {
      void storage
        .getSettings()
        .then((s) => {
          if (active) setThemeState(s.theme);
        })
        .catch(debugWarn('onboarding: settings'));
    };
    sync();
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (STORAGE_KEYS.settings in changes) sync();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  const scheme = resolveColorScheme(undefined, theme, systemDark);
  const hue = hueForStep(step);
  // Step hues are never neutral, so this sets --space-hue and clears data-neutral
  useRootSpaceHue(hue);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', scheme);
  }, [scheme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--onb-hue', String(hue));
  }, [hue]);
}
