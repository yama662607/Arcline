import { describe, expect, it } from 'vitest';
import { commandBarInitiallyVisible, parseStartPageMode } from './mode';

describe('parseStartPageMode', () => {
  it('parses the iframe modal over a webpage', () => {
    expect(parseStartPageMode('?mode=modal&t=123')).toEqual({ kind: 'modal' });
  });

  it('parses the popup window Command Bar (popup wins over commandBar)', () => {
    expect(parseStartPageMode('?commandBar=1&popup=1')).toEqual({
      kind: 'popup',
      spaceId: undefined,
    });
  });

  it('parses the New Tab Command Bar with an optional return tab', () => {
    expect(parseStartPageMode('?commandBar=1&returnTabId=42')).toEqual({
      kind: 'newtab',
      spaceId: undefined,
      returnTabId: 42,
    });
    expect(parseStartPageMode('?commandBar=1&returnTabId=abc')).toMatchObject({
      kind: 'newtab',
      returnTabId: undefined,
    });
    expect(parseStartPageMode('')).toMatchObject({ kind: 'newtab' });
  });

  it('keeps spaceId on a Command Bar tab opened for a specific Space', () => {
    expect(parseStartPageMode('?spaceId=7&commandBar=1')).toEqual({
      kind: 'newtab',
      spaceId: '7',
      returnTabId: undefined,
    });
  });

  it('parses a Space empty canvas, with or without the overlay kept open', () => {
    expect(parseStartPageMode('?spaceId=7')).toEqual({
      kind: 'canvas',
      spaceId: '7',
      openOverlay: false,
    });
    expect(parseStartPageMode('?spaceId=7&openOverlay=1')).toMatchObject({ openOverlay: true });
  });
});

describe('commandBarInitiallyVisible', () => {
  it('hides the Command Bar only on the empty canvas', () => {
    expect(commandBarInitiallyVisible({ kind: 'canvas', spaceId: '1', openOverlay: false })).toBe(
      false,
    );
    expect(commandBarInitiallyVisible({ kind: 'newtab' })).toBe(true);
    expect(commandBarInitiallyVisible({ kind: 'popup' })).toBe(true);
    expect(commandBarInitiallyVisible({ kind: 'modal' })).toBe(true);
  });
});
