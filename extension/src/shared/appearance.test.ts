import { describe, expect, it } from 'vitest';
import { resolveColorScheme, spaceHueOf } from './appearance';

describe('resolveColorScheme', () => {
  it('prefers the per-Space appearance override', () => {
    expect(resolveColorScheme('light', 'dark', true)).toBe('light');
    expect(resolveColorScheme('dark', 'light', false)).toBe('dark');
  });

  it('falls back to the global setting, then the OS preference', () => {
    expect(resolveColorScheme('auto', 'light', true)).toBe('light');
    expect(resolveColorScheme(undefined, 'dark', false)).toBe('dark');
    expect(resolveColorScheme(undefined, 'system', true)).toBe('dark');
    expect(resolveColorScheme(undefined, 'system', false)).toBe('light');
  });
});

describe('spaceHueOf', () => {
  it('uses the stored hue without a theme and -1 (neutral) without either', () => {
    expect(spaceHueOf(undefined, 210)).toBe(210);
    expect(spaceHueOf(undefined, undefined)).toBe(-1);
  });
});
