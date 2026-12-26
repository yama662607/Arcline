import { expect, test } from './fixtures';

// Typing in the Command Bar changes its list once per key. The list used to be drawn first with
// the new text and the previous text's history, then again when the new history came: the last
// top row dropped below the new one for a frame and vanished (a flicker the user saw).

test('each key changes the list once, never through an in-between list', async ({ arcline }) => {
  const visit = await arcline.context.newPage();
  for (const n of ['gitalpha', 'gizmo', 'github-notes', 'glide', 'gist-board']) {
    await visit.goto(`${arcline.serverUrl}/page/${n}`);
  }
  await visit.close();
  const bar = await arcline.context.newPage();
  await bar.goto(`chrome-extension://${arcline.extensionId}/empty-space.html?commandBar=1`);
  const input = bar.locator('input[role="combobox"]');
  await input.waitFor();
  // Every painted list, frame by frame.
  await bar.evaluate(() => {
    const w = window as unknown as { lists: string[] };
    w.lists = [];
    const tick = () => {
      const list = [...document.querySelectorAll('[role="option"]')]
        .map((r) => r.textContent ?? '')
        .join(' / ');
      if (list !== w.lists.at(-1)) w.lists.push(list);
      requestAnimationFrame(tick);
    };
    tick();
  });
  for (const ch of 'gith') {
    await input.press(ch);
    await bar.waitForTimeout(250);
  }
  const lists = await bar.evaluate(() => (window as unknown as { lists: string[] }).lists);
  // The list before typing, then one list per key (a key may also leave it as it is).
  expect(lists.length, lists.join('\n')).toBeLessThanOrEqual(1 + 4);
  // And it ends on the right answer: the history page that matches, then the web search.
  expect(lists.at(-1)).toMatch(/GITHUB-NOTES.*「gith」/);
  expect(lists.at(-1)).not.toContain('GITALPHA');
});

test('host Escape cancels a slow first open and reaches the bar after it is ready', async ({
  arcline,
}) => {
  const page = await arcline.context.newPage();
  await page.goto(`${arcline.serverUrl}/page/slow-bar`);
  await page.locator('#arcline-overlay-host').waitFor();
  // Hold just the first token write in this disposable extension worker.
  const tabId = await arcline.worker.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({ url }))[0];
    if (tab?.id === undefined) throw new Error('missing tab');
    const store = chrome.storage.session;
    const set = store.set.bind(store);
    const state = globalThis as { releaseToken?: () => void };
    Object.assign(store, {
      set: async (items: Record<string, unknown>) => {
        if ('arcline:frameTokens' in items) {
          store.set = set;
          await new Promise<void>((resolve) => {
            state.releaseToken = resolve;
          });
        }
        return set(items);
      },
    });
    return tab.id;
  }, page.url());
  const open = () =>
    arcline.worker.evaluate(
      (id) => chrome.tabs.sendMessage(id, { arclineCommandBar: 'open' }),
      tabId,
    );
  const frame = page.locator('#arcline-overlay-host iframe[title="Arcline Command Bar"]');
  await open();
  await expect
    .poll(() =>
      arcline.worker.evaluate(() => typeof (globalThis as { releaseToken?: unknown }).releaseToken),
    )
    .toBe('function');
  await page.keyboard.press('Escape');
  await arcline.worker.evaluate(() => {
    (globalThis as { releaseToken?: () => void }).releaseToken?.();
  });
  await expect(frame).toBeHidden({ timeout: 1500 });
  await open();
  const input = frame.contentFrame().getByRole('combobox');
  await expect(frame).toHaveClass(/ready/);
  await input.fill('draft');
  await page.evaluate(() => {
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  await expect(frame).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(frame).toBeHidden();
});
