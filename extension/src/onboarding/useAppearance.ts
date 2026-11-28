import { useEffect, useState } from 'react';
import { STORAGE_KEYS, storage } from '../background/storage';
import { DEFAULT_SETTINGS } from '../core/settings';
import type { ThemeMode } from '../core/types';

export type StepId = 'welcome' | 'import' | 'edge' | 'shortcut' | 'command' | 'brave' | 'done';

/** Per-step hue so the background drifts gently. Cool/calm hues only — no reds that read as warnings. */
const STEP_HUES: Record<StepId, number> = {
  welcome: 235,
  import: 170,
  edge: 275,
  shortcut: 230,
  command: 255,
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
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let active = true;
    const sync = () => {
      void storage
        .getSettings()
        .then((s) => {
          if (active) setThemeState(s.theme);
        })
        .catch(() => undefined);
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

  const scheme: 'light' | 'dark' = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', scheme);
    root.removeAttribute('data-neutral');
  }, [scheme]);

  useEffect(() => {
    const hue = hueForStep(step);
    document.documentElement.style.setProperty('--onb-hue', String(hue));
    document.documentElement.style.setProperty('--space-hue', String(hue));
  }, [step]);
}
