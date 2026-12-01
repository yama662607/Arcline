import { expect, test } from './fixtures';

test('a closed pin shows unpin, and an open pin shows close', async ({ arcline }) => {
  await arcline.setSettings({ language: 'en' });
  await arcline.worker.evaluate(async (rootId) => {
    const children = await chrome.bookmarks.getChildren(rootId);
    const space = children.find((child) => child.title !== 'Favorites');
    if (!space?.id) throw new Error('default Space missing');
    await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Closed Pin',
      url: 'https://closed-pin.example/',
    });
    await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Open Pin',
      url: 'https://example.com/',
    });
  }, arcline.rootId);

  const panel = await arcline.openPanel({ width: 360, height: 760 });
  const closed = panel.getByRole('button', { name: 'Closed Pin' });
  await expect(closed).toBeVisible();
  await closed.hover();
  await expect(panel.getByRole('button', { name: 'Unpin Closed Pin' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Close tab' })).toHaveCount(0);

  await panel.getByRole('button', { name: 'Unpin Closed Pin' }).click();
  await expect(closed).toHaveCount(0);

  const openPin = panel.getByRole('button', { name: 'Open Pin', exact: true });
  await openPin.click();
  await openPin.hover();
  await expect(panel.getByRole('button', { name: 'Close tab' })).toBeVisible();
});
