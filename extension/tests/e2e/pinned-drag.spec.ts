import { expect, test } from './fixtures';

test('dropping a pin on the middle of a folder persists the new parent', async ({ arcline }) => {
  const ids = await arcline.worker.evaluate(async (rootId) => {
    const space = (await chrome.bookmarks.getChildren(rootId)).find((n) => n.title !== 'Favorites');
    if (!space) throw new Error('missing Space');
    const folder = await chrome.bookmarks.create({ parentId: space.id, title: 'Drop target' });
    const pin = await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Draggable pin',
      url: 'https://drag.example/',
    });
    return { folder: folder.id, pin: pin.id };
  }, arcline.rootId);
  const panel = await arcline.openPanel({ width: 320, height: 760 });
  const row = (title: string) => panel.locator('li[draggable=true]').filter({ hasText: title });
  await row('Draggable pin').dragTo(row('Drop target'));
  await expect
    .poll(() =>
      arcline.worker.evaluate(async (id) => (await chrome.bookmarks.get(id))[0]?.parentId, ids.pin),
    )
    .toBe(ids.folder);
});
