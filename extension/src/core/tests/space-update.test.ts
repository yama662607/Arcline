import { expect, it } from 'vitest';
import { spaceMetaIdKey } from '../colors';
import { spaceUpdate } from '../space-update';

const main = { id: '1', title: 'Main' };
const update = { type: 'updateSpace', spaceId: main.id } as const;

it('renames one of two identically named Spaces without overwriting the other theme', () => {
  const legacy = { hue: 27 };
  const idKey = spaceMetaIdKey(main.id);
  const before = { Main: legacy, [idKey]: { hue: 56, icon: 'moon' } };
  const { nextTitle, updatedMeta } = spaceUpdate(
    { ...update, name: ' Daily ', icon: '' },
    main,
    [main, { id: '2', title: 'Main' }, { id: '3', title: 'Daily' }],
    before,
    45,
  );
  expect(nextTitle).toBe('Daily 2');
  expect(updatedMeta).toEqual({ Main: legacy, [idKey]: { hue: 56 }, 'Daily 2': { hue: 56 } });
  expect(before[idKey]).toEqual({ hue: 56, icon: 'moon' });
});

it('drops a unique old title and accepts zero as a custom hue', () => {
  const { updatedMeta } = spaceUpdate(
    { ...update, name: 'Work', hue: 0 },
    main,
    [main],
    { Main: { hue: 25, icon: 'star' } },
    35,
  );
  expect(updatedMeta.Main).toBeUndefined();
  expect(updatedMeta.Work).toEqual({ hue: 0, icon: 'star' });
});
