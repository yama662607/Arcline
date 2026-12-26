/** Skip capture if the key sender aborts, and always wait for release before the next scenario. */
export async function captureDuringHold(typing, delay, capture) {
  let timer;
  try {
    await Promise.race([
      typing.then(() => {
        throw new Error('Key hold ended before capture');
      }),
      new Promise((resolve) => {
        timer = setTimeout(resolve, delay);
      }),
    ]);
    await capture();
  } finally {
    clearTimeout(timer);
    await typing;
  }
}
