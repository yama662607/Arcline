import assert from 'node:assert/strict';
import test from 'node:test';
import { captureDuringHold } from '../real-keys/hold.mjs';

test('aborted or early input never triggers a later capture', async () => {
  let captures = 0;
  await assert.rejects(
    captureDuringHold(Promise.reject(new Error('front app changed')), 5, () => captures++),
    /front app/,
  );
  await assert.rejects(
    captureDuringHold(Promise.resolve(), 5, () => captures++),
    /ended before capture/,
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(captures, 0);
});

test('capture failure waits for the hold to finish before another scenario can run', async () => {
  const events = [];
  const input = new Promise((resolve) =>
    setTimeout(() => {
      events.push('release');
      resolve();
    }, 30),
  );
  await assert.rejects(
    captureDuringHold(input, 0, () => {
      events.push('capture');
      throw new Error('capture failed');
    }),
    /capture failed/,
  );
  assert.deepEqual(events, ['capture', 'release']);
});

test('a probe runs once during an active hold and failure after capture is still reported', async () => {
  let captures = 0;
  let release;
  const input = new Promise((_, reject) => {
    release = reject;
  });
  await assert.rejects(
    captureDuringHold(input, 0, () => {
      captures++;
      release(new Error('release error'));
    }),
    /release error/,
  );
  assert.equal(captures, 1);
});
