import { describe, expect, it } from 'vitest';
import { isMacUserAgent } from '../platform';

describe('isMacUserAgent', () => {
  it('detects macOS Chromium user agents', () => {
    expect(
      isMacUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36',
      ),
    ).toBe(true);
  });

  it('rejects Windows and Linux user agents', () => {
    expect(isMacUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131')).toBe(false);
    expect(isMacUserAgent('Mozilla/5.0 (X11; Linux x86_64) Chrome/131')).toBe(false);
  });
});
