import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { FRAME_MESSAGE } from '../../core/frame-messages';
import { DEFAULT_SETTINGS, DOCKED_BACKGROUND_KEY } from '../../core/settings';
import { createDefaultSpaceTheme } from '../../core/space-theme';
import { useSidebarHost } from './use-sidebar-host';

const host = vi.hoisted(() => ({
  listener: undefined as ((event: MessageEvent) => void) | undefined,
}));
vi.mock('../../shared/frame-auth', () => ({
  postToHost: vi.fn(),
  listenToHost: (listener: (event: MessageEvent) => void) => {
    host.listener = listener;
    return () => {
      host.listener = undefined;
    };
  },
}));

const originalParent = window.parent;
const originalUrl = window.location.href;
afterEach(() => {
  Object.defineProperty(window, 'parent', { value: originalParent, configurable: true });
  history.replaceState(null, '', originalUrl);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const draft = createDefaultSpaceTheme(50);
const setIsDragging = () => {};
function Sidebar({ preview }: { preview: boolean }) {
  const { shellRef } = useSidebarHost({
    settings: { ...DEFAULT_SETTINGS, sidebarDocked: true },
    previewTheme: preview ? draft : null,
    drawn: true,
    needsStage: false,
    overlayLocked: false,
    setIsDragging,
  });
  return <div ref={shellRef} style={{ backgroundImage: 'linear-gradient(red, blue)' }} />;
}

it('never writes a draft or an Incognito colour, even during the debounce', () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const set = vi.fn(async () => {});
  const extension: { inIncognitoContext?: boolean } = { inIncognitoContext: false };
  vi.stubGlobal('chrome', { extension, storage: { local: { set } } });
  Object.defineProperty(window, 'parent', { value: {}, configurable: true });
  history.replaceState(null, '', '/sidepanel.html?mode=overlay#docked=280');
  const root = createRoot(document.createElement('div'));
  const metrics = (incognito: boolean) => {
    expect(host.listener).toBeDefined();
    act(() =>
      host.listener?.(
        new MessageEvent('message', {
          data: { type: FRAME_MESSAGE.hostMetrics, sidebarWidth: 280, docked: true, incognito },
        }),
      ),
    );
  };
  try {
    act(() => root.render(<Sidebar preview={false} />));
    vi.advanceTimersByTime(800); // No metrics yet.
    metrics(true);
    vi.advanceTimersByTime(800);
    extension.inIncognitoContext = true;
    metrics(false);
    vi.advanceTimersByTime(800);
    expect(set).not.toHaveBeenCalled();
    delete extension.inIncognitoContext;
    metrics(true);
    metrics(false);
    vi.advanceTimersByTime(800);
    expect(set).not.toHaveBeenCalled();
    extension.inIncognitoContext = false;
    metrics(true);
    metrics(false);
    vi.advanceTimersByTime(590);
    act(() => root.render(<Sidebar preview />));
    vi.advanceTimersByTime(800);
    expect(set).not.toHaveBeenCalled();
    act(() => root.render(<Sidebar preview={false} />));
    vi.advanceTimersByTime(600);
    expect(set).toHaveBeenCalledExactlyOnceWith({ [DOCKED_BACKGROUND_KEY]: expect.any(String) });
  } finally {
    act(() => root.unmount());
  }
});
