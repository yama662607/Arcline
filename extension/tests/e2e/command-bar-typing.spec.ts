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
