import { expect, test } from './fixtures';
test('Move to another Space changes the parent of pins and folders and the group of live tabs', async ({
  arcline,
}) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/travel`);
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

test('a long destination submenu remains usable in a narrow and short side panel', async ({
  arcline,
}) => {
  await arcline.worker.evaluate(async (root) => {
    const space = (await chrome.bookmarks.getChildren(root)).find((n) => n.title !== 'Favorites');
    if (!space) throw new Error('Missing space');
    await chrome.bookmarks.create({
      parentId: space.id,
      title: 'Small window pin',
      url: 'https://pin.example/',
    });
    for (let i = 1; i <= 14; i++)
      await chrome.bookmarks.create({ parentId: root, title: `Other ${i}` });
  }, arcline.rootId);
  const panel = await arcline.openPanel({ width: 276, height: 344 });
  const pin = panel.getByRole('button', { name: /Small window pin/ }).first();
  await pin.click({ button: 'right' });
  const menu = panel.locator('.arcline-menu:popover-open');
  const visibleBox = (selector: string) =>
    panel.locator(selector).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left >= 0,
        right: r.right <= innerWidth,
        top: r.top >= 0,
        bottom: r.bottom <= innerHeight,
      };
    });
  const inside = { left: true, right: true, top: true, bottom: true };
  await expect(menu).toBeVisible();
  await expect.poll(() => visibleBox('.arcline-menu:popover-open')).toEqual(inside);
  const move = panel.getByRole('menuitem', { name: '他の Space へ移動' });
  await move.press('ArrowRight');
  await expect(panel.locator('.arcline-submenu button').first()).toBeFocused();
  await panel.keyboard.press('End');
  await expect(panel.getByRole('menuitem', { name: 'Other 14', exact: true })).toBeFocused();
  await panel.keyboard.press('ArrowLeft');
  await expect(move).toBeFocused();
  await panel.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await pin.click({ button: 'right' });
  await move.hover();
  await expect(panel.locator('.arcline-submenu')).toBeVisible();
  await panel.setViewportSize({ width: 250, height: 260 });
  await expect.poll(() => visibleBox('.arcline-menu:popover-open')).toEqual(inside);
  await expect.poll(() => visibleBox('.arcline-submenu')).toEqual(inside);
  await panel.getByRole('menuitem', { name: 'Other 14', exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect
    .poll(() =>
      arcline.worker.evaluate(async () => {
        const [pin] = await chrome.bookmarks.search({ title: 'Small window pin' });
        return pin?.parentId && (await chrome.bookmarks.get(pin.parentId))[0]?.title;
      }),
    )
    .toBe('Other 14');
});
