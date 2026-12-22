import { describe, expect, it } from 'vitest';
import { canBindSwitcherKey, switcherPresets } from './SwitcherKeysEditor';

describe('switcher key presets', () => {
  const codes = (isMac: boolean) =>
    switcherPresets(isMac).flatMap((p) => Object.values(p.keys).flat());

  it('binds no key that closes a tab or opens a window while Ctrl is held off macOS', () => {
    // Ctrl+W, Ctrl+N and Ctrl+T belong to the browser there; a page cannot keep them.
    for (const reserved of ['KeyW', 'KeyN', 'KeyT']) expect(codes(false)).not.toContain(reserved);
    expect(switcherPresets(false).map((p) => p.id)).toEqual(['vim', 'arrows']);
  });

  it('does not let those keys be recorded off macOS either', () => {
    expect(canBindSwitcherKey('KeyW', false)).toBe(false);
    expect(canBindSwitcherKey('Shift+KeyN', false)).toBe(false);
    expect(canBindSwitcherKey('KeyW', true)).toBe(true);
    expect(canBindSwitcherKey('KeyJ', false)).toBe(true);
  });

  it('offers all four sets on macOS', () => {
    expect(switcherPresets(true).map((p) => p.id)).toEqual(['emacs', 'vim', 'wasd', 'arrows']);
  });
});
