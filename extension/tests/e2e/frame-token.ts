import { type ArclineFixture, expect } from './fixtures';

export function delayNextFrameToken(arcline: ArclineFixture) {
  // Hold just the next token write in this disposable extension worker.
  const holdToken = () =>
    arcline.worker.evaluate(async () => {
      const store = chrome.storage.session;
      const set = store.set.bind(store);
      const state = globalThis as { releaseToken?: () => void };
      delete state.releaseToken;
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
    });
  const waitForRequest = () =>
    expect
      .poll(() =>
        arcline.worker.evaluate(
          () => typeof (globalThis as { releaseToken?: unknown }).releaseToken,
        ),
      )
      .toBe('function');
  const releaseToken = () =>
    arcline.worker.evaluate(() => {
      (globalThis as { releaseToken?: () => void }).releaseToken?.();
    });
  return { holdToken, waitForRequest, releaseToken };
}
