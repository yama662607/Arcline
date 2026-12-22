import { describe, expect, it } from 'vitest';
import { lostSpaceKeys, needsUpdateNotice } from '../update-notice';

describe('the notice about page pictures', () => {
  it('is for people updating from a version without them', () => {
    expect(needsUpdateNotice('update', '1.0.4')).toBe(true);
    expect(needsUpdateNotice('update', '1.0.0')).toBe(true);
    expect(needsUpdateNotice('update', '0.9.12')).toBe(true);
  });

  it('is not for new installs, browser updates or later versions', () => {
    expect(needsUpdateNotice('install', undefined)).toBe(false);
    expect(needsUpdateNotice('chrome_update', undefined)).toBe(false);
    expect(needsUpdateNotice('update', undefined)).toBe(false);
    expect(needsUpdateNotice('update', '1.0.5')).toBe(false);
    expect(needsUpdateNotice('update', '1.1.0')).toBe(false);
  });
});

describe('the Space keys the notice mentions', () => {
  it('are the ones left without a key, also when only one is', () => {
    expect(lostSpaceKeys('', '', true)).toBe('⌃⇧←/→');
    expect(lostSpaceKeys('', '⌃⇧Y', true)).toBe('⌃⇧←');
    expect(lostSpaceKeys('⌃⇧Y', '', true)).toBe('⌃⇧→');
    expect(lostSpaceKeys('⌃⇧J', '⌃⇧K', true)).toBe('');
    expect(lostSpaceKeys('', '', false)).toBe('Alt+Shift+←/→');
    expect(lostSpaceKeys('Ctrl+Shift+Y', '', false)).toBe('Alt+Shift+→');
  });
});
