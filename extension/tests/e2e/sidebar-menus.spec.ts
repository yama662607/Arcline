import { expect, test } from './fixtures';
test('Move to another Space changes the parent of pins and folders and the group of live tabs', async ({
  arcline,
}) => {
  const page = await arcline.context.newPage();
  await page.goto(arcline.serverUrl + '/page/travel');
  const destination = await arcline.worker.evaluate(async (rootId) => {
    const space = (await chrome.bookmarks.getChildren(rootId)).find((n) => n.title !== 'Favorites');
    if (!space) throw new Error('missing Space');
    await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Move pin',
      url: 'https://pin.example/',
    });
    await chrome.bookmarks.create({ parentId: space.id, title: 'Move folder' });
    return (await chrome.bookmarks.create({ parentId: rootId, title: 'Destination' })).id;
  }, arcline.rootId);
  const panel = await arcline.openPanel({ width: 900, height: 800 });
  const move = async (name: RegExp) => {
    await panel.getByRole('button', { name }).first().click({ button: 'right' });
    await panel.getByRole('menuitem', { name: '他の Space へ移動' }).hover();
    await panel.getByRole('menuitem', { name: 'Destination' }).click();
  };
  await move(/Move pin/);
  await move(/Move folder/);
  await expect
    .poll(() =>
      arcline.worker.evaluate(
        async (id) => (await chrome.bookmarks.getChildren(id)).map((n) => n.title).sort(),
        destination,
      ),
    )
    .toEqual(['Move folder', 'Move pin']);
  await move(/Page TRAVEL/i);
  await expect
    .poll(() =>
      arcline.worker.evaluate(async () => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url?.endsWith('/page/travel'));
        return tab && tab.groupId >= 0
          ? (await chrome.tabGroups.get(tab.groupId)).title
          : undefined;
      }),
    )
    .toBe('Destination');
});
