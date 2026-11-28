import { useEffect, useState } from 'react';
import { isNeutralHue } from '../core/colors';
import { primaryHueFromTheme } from '../core/space-theme';
import type { SpaceAppearance, SpaceTheme, ThemeMode } from '../core/types';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Live OS dark-mode preference. */
export function useSystemDark(): boolean {
  const [dark, setDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia(DARK_QUERY).matches
      : true,
  );
  useEffect(() => {
    const mq = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return dark;
}

/** Per-Space appearance override wins, then the global setting, then the OS preference. */
export function resolveColorScheme(
  spaceAppearance: SpaceAppearance | undefined,
  settingsTheme: ThemeMode,
  systemDark: boolean,
): 'light' | 'dark' {
  if (spaceAppearance === 'light' || spaceAppearance === 'dark') return spaceAppearance;
  if (settingsTheme === 'light' || settingsTheme === 'dark') return settingsTheme;
  return systemDark ? 'dark' : 'light';
}

/** Theme-derived hue, falling back to the Space's stored hue (or neutral). */
export function spaceHueOf(theme: SpaceTheme | undefined, fallbackHue: number | undefined): number {
  return theme ? primaryHueFromTheme(theme) : (fallbackHue ?? -1);
}

/** Applies the Space hue to :root (`--space-hue`, or `data-neutral` for charcoal Spaces). */
export function useRootSpaceHue(hue: number): void {
  useEffect(() => {
    const root = document.documentElement;
    if (isNeutralHue(hue)) {
      root.setAttribute('data-neutral', 'true');
    } else {
      root.removeAttribute('data-neutral');
      root.style.setProperty('--space-hue', String(hue));
    }
  }, [hue]);
}
