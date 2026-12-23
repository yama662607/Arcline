import { existsSync, rmSync } from 'node:fs';
import type { BrowserContext } from '@playwright/test';
import { expect, test, withTestResources } from './fixtures';

test('a setup exception closes isolated Chromium, server and profile', async () => {
  let context: BrowserContext | undefined;
  let closed = false;
  let url = '';
  let profile = '';
  await expect(
    withTestResources(async (resources) => {
      context = resources.context;
      context.on('close', () => {
        closed = true;
      });
      url = resources.server.url;
      profile = resources.userDataDir;
      const page = await context.newPage();
      await page.goto(url);
      expect(existsSync(profile)).toBe(true);
      throw new Error('intentional setup fault');
    }),
  ).rejects.toThrow('intentional setup fault');
  expect(context).toBeDefined();
  expect(closed).toBe(true);
  expect(existsSync(profile)).toBe(false);
  await expect(fetch(url)).rejects.toThrow();
});

test('a context close failure retains the profile and still closes the server', async () => {
  let closeReal: (() => Promise<void>) | undefined;
  let profile = '';
  let url = '';
  try {
    await withTestResources(async (resources) => {
      profile = resources.userDataDir;
      url = resources.server.url;
      closeReal = resources.context.close.bind(resources.context);
      resources.context.close = async () => {
        throw new Error('intentional close fault');
      };
      throw new Error('intentional setup fault');
    });
    throw new Error('expected both failures');
  } catch (error) {
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map(String)).toEqual([
      'Error: intentional setup fault',
      'Error: intentional close fault',
    ]);
    expect(existsSync(profile)).toBe(true);
    await expect(fetch(url)).rejects.toThrow();
  } finally {
    // Only the test-owned live profile, and only after the real shutdown succeeds.
    await closeReal?.();
    if (profile && closeReal) rmSync(profile, { recursive: true, force: true });
  }
});
