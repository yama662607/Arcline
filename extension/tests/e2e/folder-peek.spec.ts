import { expect, test } from './fixtures';

test('hovering a folder opens its contents and a search field', async ({ arcline }) => {
  await arcline.worker.evaluate(async (rootId) => {
    const children = await chrome.bookmarks.getChildren(rootId);
    const space = children.find((child) => child.title !== 'Favorites');
    if (!space?.id) throw new Error('default Space missing');
    const folder = await chrome.bookmarks.create({ parentId: space.id, title: 'LLM-API' });
    await chrome.bookmarks.create({
      parentId: folder.id,
      title: 'Kimi API Usage',
      url: 'https://kimi.example/',
    });
  }, arcline.rootId);
  await arcline.setSettings({ language: 'en' });

  const panel = await arcline.openPanel({ width: 960, height: 760 });
  await panel.getByRole('button', { name: 'LLM-API' }).hover();
  const search = panel.getByRole('textbox', { name: /LLM-API/ });
  await expect(search).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Kimi API Usage' })).toBeVisible();

  await search.fill('zzz');
  await expect(panel.getByRole('button', { name: 'Kimi API Usage' })).toHaveCount(0);
  await expect(panel.getByText('No matching items')).toBeVisible();
});
