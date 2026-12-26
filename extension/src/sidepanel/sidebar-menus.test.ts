import { expect, it, vi } from 'vitest';
import { moveSpaceItems } from './sidebar-menus';

const spaces = [
  { id: 'a', name: 'A' },
  { id: 'b', name: 'B' },
  { id: 'c', name: 'C' },
];
it('omits Move when the current Space is the only destination', () => {
  expect(moveSpaceItems(spaces.slice(0, 1), 'a', 'folder', 'Move', vi.fn())).toEqual([]);
});
it.each(['pin', 'folder', 'tab'] as const)(
  'offers other Spaces in order and moves the %s to the chosen id',
  (kind) => {
    const move = vi.fn();
    const [menu] = moveSpaceItems(spaces, 'b', kind, 'Move', move);
    if (menu?.kind !== 'submenu') throw new Error('expected a submenu');
    expect(menu.items.map((item) => item.label)).toEqual(['A', 'C']);
    expect(move).not.toHaveBeenCalled();
    menu.items[1]?.onSelect();
    expect(move).toHaveBeenCalledExactlyOnceWith('c');
  },
);
