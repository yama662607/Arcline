import { afterEach, describe, expect, it, vi } from 'vitest';
import { debugFallback, debugWarn, setDebugLogging } from '../debug-log';

describe('debugWarn', () => {
  afterEach(() => {
    setDebugLogging(false);
    vi.restoreAllMocks();
  });

  it('swallows the rejection silently by default', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(Promise.reject(new Error('gone')).catch(debugWarn('tabs.update'))).resolves.toBe(
      undefined,
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('logs the label and error when debug logging is enabled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setDebugLogging(true);
    const err = new Error('No tab with id: 5');
    await Promise.reject(err).catch(debugWarn('index: tabs.update'));
    expect(warn).toHaveBeenCalledWith('[Arcline] index: tabs.update', err);
  });

  it('returns the fallback after logging', async () => {
    setDebugLogging(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      Promise.reject(new Error('missing')).catch(debugFallback('tabs.query', [] as number[])),
    ).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });
});
