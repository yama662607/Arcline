import { expect, test } from './fixtures';

test('holding a favorite slides it into another slot', async ({ arcline }) => {
  await arcline.worker.evaluate(async (favoritesId) => {
    for (const [title, url] of [
      ['Alpha', 'https://alpha.example/'],
      ['Beta', 'https://beta.example/'],
      ['Gamma', 'https://gamma.example/'],
      ['Delta', 'https://delta.example/'],
    ] as const) {
      await chrome.bookmarks.create({ parentId: favoritesId, title, url });
    }
  }, arcline.favoritesId);

  const panel = await arcline.openPanel({ width: 320, height: 760 });
  const alpha = panel.getByRole('button', { name: 'Alpha' });
  const gamma = panel.getByRole('button', { name: 'Gamma' });
  await expect(alpha).toBeVisible();
  await expect(gamma).toBeVisible();

  const from = await alpha.boundingBox();
  const to = await gamma.boundingBox();
  if (!from || !to) throw new Error('favorite tiles have no box');

  await panel.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await panel.mouse.down();
  await panel.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 16 });
  await panel.mouse.up();

  const titles = () =>
    arcline.worker.evaluate(async (favoritesId) => {
      const children = await chrome.bookmarks.getChildren(favoritesId);
      return children.map((child) => child.title);
    }, arcline.favoritesId);

  await expect.poll(titles).toEqual(['Beta', 'Gamma', 'Alpha', 'Delta']);
});
