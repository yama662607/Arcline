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
    await panel.mouse.down();
    await panel.mouse.move(2, 2);
    await panel.mouse.up();
    await expect(dialog).toBeVisible();
    await panel.mouse.click(2, 2);
    await expect(dialog).toHaveCount(0);
    await panel.getByRole('button', { name }).click();
    await expect(dialog).toBeVisible();
    await dialog.evaluate((el) => el.removeAttribute('closedby'));
    await panel.mouse.move(2, 2);
    await panel.mouse.down();
    // Settings can change while the pointer is down, rerendering the sidebar.
    const showTopBar = name !== 'テーマカラーを編集';
    await arcline.setSettings({ showTopBar });
    await expect(panel.locator('header input[type=search]')).toHaveCount(showTopBar ? 1 : 0);
    await panel.mouse.up();
    await expect(dialog).toHaveCount(0);
  }
});

test('settings share toggles across tabs and retain archive search and import errors', async ({
  arcline,
}) => {
  const panel = await arcline.openPanel({ width: 320, height: 800 });
  await panel.getByRole('button', { name: '設定・アーカイブ・Arcインポート' }).click();
  const dialog = panel.getByRole('dialog');
  const tab = (name: string | RegExp) => dialog.getByRole('button', { name, exact: true }).click();
  for (const name of ['空の Space ではテーマを表示', '二本指の横スワイプで Space を切替']) {
    const toggle = dialog.getByRole('switch', { name, exact: true });
    const before = await toggle.isChecked();
    await toggle.click();
    await tab('操作');
    const other = dialog.getByRole('switch', { name: `${name}（操作タブ）` });
    await expect(other).toBeChecked({ checked: !before });
    await other.click();
    await tab('一般');
    await expect(toggle).toBeChecked({ checked: before });
  }
  await tab(/^アーカイブ/);
  const search = dialog.getByPlaceholder('アーカイブを検索...');
  await search.fill('example');
  await tab('Arc');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'draft.json',
    mimeType: 'application/json',
    buffer: Buffer.from('invalid'),
  });
  const error = dialog.getByText('有効な JSON ファイルを選択してください。');
  await expect(error).toBeVisible();
  await tab(/^アーカイブ/);
  await expect(search).toHaveValue('example');
  await tab('Arc');
  await expect(error).toBeVisible();
});
