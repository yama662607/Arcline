/** Track one real pointer across the panel boundary. Only its release commits a width. */
export function trackResizeDrag(
  handle: HTMLElement,
  start: PointerEvent,
  move: (clientX: number) => void,
  finish: (commit: boolean) => void,
): () => void {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const matches = (event: PointerEvent) => event.isTrusted && event.pointerId === start.pointerId;
  const end = (commit: boolean) => {
    if (listeners.signal.aborted) return;
    listeners.abort();
    if (handle.hasPointerCapture(start.pointerId)) handle.releasePointerCapture(start.pointerId);
    finish(commit);
  };
  const stop = (event: PointerEvent) => {
    if (matches(event)) end(event.type === 'pointerup');
  };
  handle.setPointerCapture(start.pointerId);
  window.addEventListener(
    'pointermove',
    (event) => {
      if (matches(event)) move(event.clientX);
    },
    options,
  );
  window.addEventListener('pointerup', stop, options);
  window.addEventListener('pointercancel', stop, options);
  window.addEventListener('lostpointercapture', stop, options);
  window.addEventListener(
    'blur',
    (event) => {
      if (event.isTrusted) end(false);
    },
    { signal: listeners.signal },
  );
  return () => end(false);
}
