import { describe, expect, test } from 'vitest';
import {
  planLayer,
  planWindowBox,
  rebaseMedia,
  rebasePercent,
  rebaseViewportUnits,
  shiftForScriptPlaced,
} from '../page-fit';

const auto = { left: 'auto', right: 'auto', width: 'auto', minWidth: 'auto', maxWidth: 'none' };

/** Evaluates the px and % arithmetic the plans are made of, for a window `w` px wide. */
function resolve(value: string, w: number): number {
  const js = value
    .replace(/calc/g, '')
    .replace(/(-?[\d.]+)%/g, (_, p) => `(${(Number(p) * w) / 100})`)
    .replace(/px/g, '')
    .replace(/--/g, '+');
  return new Function(`return ${js}`)() as number;
}

describe('boxes positioned against the window', () => {
  // A 1440px window with a 240px sidebar must give what a 1200px window gives, 240px further right.
  const place = (box: Partial<typeof auto>) => planWindowBox({ ...auto, ...box }, 240, 1440);

  test.each([['0px'], ['16px'], ['50%'], ['calc(50% - 300px)'], ['-320px'], ['100%']])(
    'left: %s starts where it would in the free area',
    (left) => {
      expect(resolve(place({ left }).left ?? '', 1440)).toBeCloseTo(resolve(left, 1200) + 240);
    },
  );

  test.each([['100%'], ['calc(100% - 32px)'], ['33.3333%']])('width: %s', (width) => {
    expect(resolve(place({ width }).width ?? '', 1440)).toBeCloseTo(resolve(width, 1200), 1);
  });

  test('a width of 100vw arrives as px and shrinks too', () => {
    expect(place({ width: '1440px' }).width).toBe('1200px');
    expect(place({ width: '600px' }).width).toBeUndefined();
  });

  test('a box attached to the right, or following the page, is left alone', () => {
    expect(place({ right: '0px', width: '400px' })).toEqual({});
    expect(place({})).toEqual({});
  });

  test('a share of the window from the right shrinks', () => {
    expect(resolve(place({ right: '50%' }).right ?? '', 1440)).toBeCloseTo(600);
  });

  test('numbers in scientific notation and negative percentages', () => {
    expect(resolve(rebasePercent('calc(-50% + 1e1px)', 240), 1440)).toBeCloseTo(-590);
  });
});

describe('boxes a script placed', () => {
  test('a menu beside its button stays', () => {
    expect(shiftForScriptPlaced({ left: 600, right: 800 }, 240, 1440)).toBe(0);
    expect(shiftForScriptPlaced({ left: 240, right: 440 }, 240, 1440)).toBe(0);
  });
  test('one reaching under the sidebar moves just clear of it', () => {
    expect(shiftForScriptPlaced({ left: 200, right: 500 }, 240, 1440)).toBe(48);
  });
  test('one on the window edge moves by the whole sidebar', () => {
    expect(shiftForScriptPlaced({ left: 0, right: 300 }, 240, 1440)).toBe(240);
  });
  test('one parked outside the window stays there', () => {
    expect(shiftForScriptPlaced({ left: -9999, right: -9700 }, 240, 1440)).toBe(0);
  });
});

describe('media queries', () => {
  test.each([
    ['(min-width: 1280px)', '(min-width: calc(1280px + 240px))'],
    ['screen and (max-width:48em)', 'screen and (max-width:calc(48em + 240px))'],
    ['(width >= 40rem)', '(width >= calc(40rem + 240px))'],
    ['(400px <= width < 700px)', '(calc(400px + 240px) <= width < calc(700px + 240px))'],
    ['(40em < width)', '(calc(40em + 240px) < width)'],
    [
      '(min-width: 600px) and (max-width: calc(60em - 1px))',
      '(min-width: calc(600px + 240px)) and (max-width: calc(calc(60em - 1px) + 240px))',
    ],
    ['not all and (min-width: 1px)', 'not all and (min-width: calc(1px + 240px))'],
  ])('%s', (query, expected) => {
    expect(rebaseMedia(query, 240)).toBe(expected);
  });
  test.each([
    ['(max-device-width: 600px)'],
    ['print'],
    ['(min-height: 600px)'],
    ['(prefers-color-scheme: dark)'],
  ])('%s is not about the window width', (query) => {
    expect(rebaseMedia(query, 240)).toBe(query);
  });
});

describe('viewport-covering layers', () => {
  test('adds padding and leaves position alone', () => {
    expect(planLayer({ ...auto, paddingLeft: '12px' }, false, 240, 1440)).toEqual({
      'padding-left': 'calc(12px + 240px)',
    });
  });

  test('shrinks a content-box layer whose width spans the window', () => {
    const plan = planLayer(
      { ...auto, width: '100%', minWidth: '1440px', paddingLeft: '0px' },
      true,
      240,
      1440,
    );
    expect(resolve(plan.width ?? '', 1440)).toBeCloseTo(1200);
    expect(plan['padding-left']).toBe('calc(0px + 240px)');
    expect(plan['min-width']).toBe('1200px');
  });
});

describe('viewport units', () => {
  test.each([
    ['width: 100vw;', 'width: calc(100vw - 240px);'],
    ['width: 100vi;', 'width: calc(100vi - 240px);'],
    [
      'width: 50svi; max-width: 80lvi; min-width: 20dvi;',
      'width: calc(50svi - 120px); max-width: calc(80lvi - 192px); min-width: calc(20dvi - 48px);',
    ],
    ['margin-left: calc(50% - 50vw);', 'margin-left: calc(50% - calc(50vw - 120px));'],
    ['margin-left: -50vw;', 'margin-left: calc(-50vw - -120px);'],
    ['width: min(25vw, 350px);', 'width: min(calc(25vw - 60px), 350px);'],
    ['font-size: .5vw; --gap: 2dvw;', 'font-size: calc(.5vw - 1.2px); --gap: calc(2dvw - 4.8px);'],
  ])('%s', (css, expected) => {
    expect(rebaseViewportUnits(css, 240)).toBe(expected);
  });
  test.each([
    ['url("/img/100vw.png")'],
    ['url(/img/100vw.png)'],
    ['"100vw"'],
    ["'it\\'s 100vw'"],
    ['height: 100vh;'],
    ['width: var(--w-50vw);'],
    ['left: 0vw;'],
    ['color: #11vw11;'],
  ])('%s stays', (css) => {
    expect(rebaseViewportUnits(css, 240)).toBe(css);
  });
});
