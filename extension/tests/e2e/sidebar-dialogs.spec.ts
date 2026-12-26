import { expect, test } from './fixtures';

test('without closedBy, only a press and release on the backdrop dismisses sidebar dialogs', async ({
  arcline,
}) => {
  await arcline.context.addInitScript(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy');
  });
  const panel = await arcline.openPanel({ width: 1280, height: 900 });
  for (const name of [
    '設定・アーカイブ・Arcインポート',
    'テーマカラーを編集',
    'Space アイコンを変更',
  ]) {
    await panel.getByRole('button', { name }).click();
    const dialog = panel.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.evaluate((el) => {
      // Simulate a browser that also ignores the HTML attribute.
      el.removeAttribute('closedby');
      if ('closedBy' in HTMLDialogElement.prototype) throw new Error('fallback unavailable');
    });
    const box = await dialog.boundingBox();
    if (!box) throw new Error('missing dialog');
    await panel.mouse.move(2, 2);
    await panel.mouse.down();
    await panel.mouse.move(box.x + 20, box.y + 12);
    await panel.mouse.up();
    await expect(dialog).toBeVisible();
    await panel.mouse.click(2, 2);
    await expect(dialog).toHaveCount(0);
  }
});
