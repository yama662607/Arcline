import { expect, it } from 'vitest';
import { dropZoneAt, isSidebarDrag } from './drag';

it.each([
  [23, 'before'],
  [24, 'before'],
  [24.1, 'inside'],
  [50, 'inside'],
  [75.9, 'inside'],
  [76, 'after'],
  [77, 'after'],
] as const)('folder at %s percent: %s', (percent, expected) => {
  expect(dropZoneAt(100 + percent, { top: 100, height: 100 }, 'folder')).toBe(expected);
});
it.each(['pin', 'tab'] as const)('%s has no inside zone and ties go after', (kind) => {
  expect(dropZoneAt(19.9, { top: 10, height: 20 }, kind)).toBe('before');
  expect(dropZoneAt(20, { top: 10, height: 20 }, kind)).toBe('after');
});
it('retains collapsed row behavior and accepts only the sidebar data type', () => {
  expect(dropZoneAt(5, { top: 5, height: 0 }, 'pin')).toBe('before');
  expect(dropZoneAt(5, { top: 5, height: 0 }, 'tab')).toBe('after');
  expect(isSidebarDrag({ types: ['text/plain', 'application/x-arcline-space'] })).toBe(false);
  expect(isSidebarDrag({ types: ['text/plain', 'application/x-arcline-drag'] })).toBe(true);
});
