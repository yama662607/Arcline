import { afterEach, expect, it, vi } from 'vitest';
import { holdFirstPaint } from './first-paint';

afterEach(() => {
  document.adoptedStyleSheets = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('releases the page once after one second even if startup never finishes', () => {
  vi.useFakeTimers();
  const existing = new CSSStyleSheet();
  document.adoptedStyleSheets = [existing];
  const release = vi.fn();
  const hold = holdFirstPaint(release);
  expect(hold.held).toBe(true);
  expect(document.adoptedStyleSheets).toHaveLength(2);
  vi.advanceTimersByTime(999);
  expect(release).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(hold.held).toBe(false);
  hold.release();
  expect(release).toHaveBeenCalledOnce();
  expect(document.adoptedStyleSheets).toEqual([existing]);
});

it('keeps an early release final and preserves sheets added during the hold', () => {
  vi.useFakeTimers();
  const release = vi.fn();
  const hold = holdFirstPaint(release);
  const late = new CSSStyleSheet();
  document.adoptedStyleSheets.push(late);
  hold.release();
  expect(document.adoptedStyleSheets).toEqual([late]);
  vi.advanceTimersByTime(1500);
  expect(release).toHaveBeenCalledOnce();
});

it('does not hide an already painted or background page', () => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  expect(holdFirstPaint().held).toBe(false);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(performance, 'getEntriesByName').mockReturnValue([{} as PerformanceEntry]);
  expect(holdFirstPaint().held).toBe(false);
  expect(document.adoptedStyleSheets).toHaveLength(0);
});
