import { describe, expect, it } from 'vitest';
import { isImeComposing } from '../ime';

describe('isImeComposing', () => {
  it('is true for keys an IME holds, from DOM or React events', () => {
    expect(isImeComposing({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeComposing({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeComposing({ nativeEvent: { isComposing: true } })).toBe(true);
  });
  it('is false for an ordinary Enter', () => {
    expect(isImeComposing({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeComposing({ nativeEvent: { isComposing: false, keyCode: 13 } })).toBe(false);
  });
});
