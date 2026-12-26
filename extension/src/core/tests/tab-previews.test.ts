import { describe, expect, it } from 'vitest';
import {
  isCapturableUrl,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  previewCrop,
  previewMatches,
  previewsToEvict,
} from '../tab-previews';

describe('tab previews', () => {
  it('keeps every preview while within both limits', () => {
    const index = { 1: { at: 1, bytes: 10 }, 2: { at: 2, bytes: 10 } };
    expect(previewsToEvict(index, { maxCount: 2, maxBytes: 20 })).toEqual([]);
  });

  it('drops the oldest first until there are few enough', () => {
    const index = { 7: { at: 30, bytes: 1 }, 3: { at: 10, bytes: 1 }, 5: { at: 20, bytes: 1 } };
    expect(previewsToEvict(index, { maxCount: 1, maxBytes: 100 })).toEqual([3, 5]);
  });

  it('drops the oldest first until they are small enough, however few', () => {
    const index = { 1: { at: 1, bytes: 400 }, 2: { at: 2, bytes: 400 }, 3: { at: 3, bytes: 400 } };
    expect(previewsToEvict(index, { maxCount: 10, maxBytes: 900 })).toEqual([1]);
    expect(previewsToEvict(index, { maxCount: 10, maxBytes: 300 })).toEqual([1, 2, 3]);
  });

  it('shows a preview only for the page it was taken of, anchors aside', () => {
    expect(previewMatches('https://a.test/x#top', 'https://a.test/x#end')).toBe(true);
    expect(previewMatches('https://a.test/x', 'https://a.test/y')).toBe(false);
    expect(previewMatches('https://a.test/x?q=1', 'https://a.test/x?q=2')).toBe(false);
  });

  it('keeps the top of a tall page and the middle of a wide one, in the preview shape', () => {
    const ratio = PREVIEW_WIDTH / PREVIEW_HEIGHT;
    const tall = previewCrop(1600, 2400);
    expect(tall).toEqual({ sx: 0, sy: 0, sw: 1600, sh: Math.round(1600 / ratio) });
    const wide = previewCrop(3200, 1000);
    expect(wide.sy).toBe(0);
    expect(wide.sh).toBe(1000);
    expect(wide.sx * 2 + wide.sw).toBe(3200);
    expect(Math.abs(wide.sw / wide.sh - ratio)).toBeLessThan(0.01);
  });

  it('leaves the docked sidebar out of the picture', () => {
    const { sx, sw } = previewCrop(1600, 2400, 0.25);
    expect([sx, sw]).toEqual([400, 1200]);
    expect(previewCrop(1601, 2400, 0.25).sx).toBe(401);
    const wide = previewCrop(3200, 800, 0.25);
    expect(wide.sx).toBeGreaterThanOrEqual(800);
    expect(wide.sx + wide.sw / 2).toBe(2000);
  });

  it('captures web pages and files, not browser or store pages', () => {
    expect(isCapturableUrl('https://a.test/')).toBe(true);
    expect(isCapturableUrl('http://127.0.0.1:3000/')).toBe(true);
    expect(isCapturableUrl('file:///tmp/a.html')).toBe(true);
    expect(isCapturableUrl('brave://settings')).toBe(false);
    expect(isCapturableUrl('chrome-extension://x/guide.html')).toBe(false);
    expect(isCapturableUrl(undefined)).toBe(false);
  });
});
