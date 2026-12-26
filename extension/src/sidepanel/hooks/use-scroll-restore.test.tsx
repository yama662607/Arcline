import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useScrollRestore } from './use-scroll-restore';

const storageKey = 'arcline:sidebarScroll';
const position = (top: number) => ({ [storageKey]: { '1:a': top } });
let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount() {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('main');
  const scrollRef = { current: el };
  let release!: (value: ReturnType<typeof position>) => void;
  const initial = new Promise<ReturnType<typeof position>>((resolve) => {
    release = resolve;
  });
  let stored = position(240);
  const get = vi.fn(async () => stored).mockReturnValueOnce(initial);
  const set = vi.fn(async (next: typeof stored) => {
    stored = next;
  });
  const onChanged = { addListener: vi.fn(), removeListener: vi.fn() };
  vi.stubGlobal('chrome', { storage: { session: { get, set }, onChanged } });
  let actions!: ReturnType<typeof useScrollRestore>;
  function Panel({ space }: { space: string }) {
    actions = useScrollRestore({ scrollRef, scrollKey: space, paused: false, ready: true });
    return null;
  }
  root = createRoot(document.createElement('div'));
  const render = (space: string) => act(() => root?.render(<Panel space={space} />));
  render('1:a');
  return {
    el,
    set,
    render,
    scroll(top: number) {
      el.scrollTop = top;
      actions.handleMainScroll();
    },
    flush() {
      actions.flushScrollTop();
    },
    notify(top: number) {
      onChanged.addListener.mock.calls.at(-1)?.[0](
        { [storageKey]: { newValue: position(top)[storageKey] } },
        'session',
      );
    },
    async resolve() {
      release(position(240));
      await initial;
      await Promise.resolve();
    },
  };
}

it('does not flush a placeholder zero while waiting for the saved position', async () => {
  const panel = mount();
  panel.flush();
  await panel.resolve();
  expect(panel.set).not.toHaveBeenCalled();
  expect(panel.el.scrollTop).toBe(240);
});

it('manual scrolling beats a late storage read and its animation-frame retry', async () => {
  const panel = mount();
  panel.scroll(350);
  await panel.resolve();
  await vi.advanceTimersByTimeAsync(75);
  expect(panel.el.scrollTop).toBe(350);
  expect(panel.set).toHaveBeenCalledWith(position(350));
});

it('a newer session notification invalidates a pending restore', async () => {
  const panel = mount();
  panel.notify(460);
  await panel.resolve();
  await vi.advanceTimersByTimeAsync(30);
  expect(panel.el.scrollTop).toBe(460);
  expect(panel.set).not.toHaveBeenCalled();
});

it('does not undo a scroll on the frame following restoration', async () => {
  const panel = mount();
  await panel.resolve();
  expect(panel.el.scrollTop).toBe(240);
  panel.scroll(310);
  await vi.advanceTimersByTimeAsync(75);
  expect(panel.el.scrollTop).toBe(310);
  expect(panel.set).toHaveBeenCalledWith(position(310));
});

it('a Space without a saved position starts at the top, even during a pending frame', async () => {
  const panel = mount();
  await panel.resolve();
  expect(panel.el.scrollTop).toBe(240);
  panel.render('1:b');
  await vi.advanceTimersByTimeAsync(30);
  expect(panel.el.scrollTop).toBe(0);
  expect(panel.set).not.toHaveBeenCalled();
});

it('finishes saving a recent movement before restoring on an immediate tab return', async () => {
  const panel = mount();
  await panel.resolve();
  panel.scroll(330);
  panel.flush();
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(30);
  expect(panel.set).toHaveBeenCalledWith(position(330));
  expect(panel.el.scrollTop).toBe(330);
});
