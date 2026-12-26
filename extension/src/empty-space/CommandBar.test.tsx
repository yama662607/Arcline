import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandBarTab } from '../core/command-bar';
import { EMPTY_STATE } from '../core/derive';
import { DEFAULT_SETTINGS } from '../core/settings';
import { CommandBar } from './CommandBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABS: CommandBarTab[] = [
  { id: 1, windowId: 1, title: 'Alpha docs', url: 'https://alpha.example/', active: true },
  { id: 2, windowId: 1, title: 'Beta board', url: 'https://beta.example/' },
];

describe('CommandBar keyboard', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onCancel = vi.fn();
  const onExecute = vi.fn(async () => undefined);
  const onNavigate = vi.fn(async () => undefined);

  beforeEach(async () => {
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      value: { history: { search: async () => [] } },
    });
    onCancel.mockClear();
    onExecute.mockClear();
    onNavigate.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <CommandBar
          windowId={1}
          state={EMPTY_STATE}
          space={undefined}
          settings={DEFAULT_SETTINGS}
          openTabs={TABS}
          archived={[]}
          cardRef={createRef<HTMLElement>()}
          onCancel={onCancel}
          onExecute={onExecute}
          onNavigate={onNavigate}
        />,
      );
    });
    // Initial history fetch resolves, then the card renders
    await act(async () => {
      await Promise.resolve();
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const input = () => {
    const el = container.querySelector<HTMLInputElement>('input[role="combobox"]');
    if (!el) throw new Error('Command Bar input not rendered');
    return el;
  };
  const press = async (key: string, init: KeyboardEventInit & { keyCode?: number } = {}) => {
    await act(async () => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      // jsdom ignores keyCode in the init dict; Chrome sends 229 for keys an IME is holding.
      if (init.keyCode !== undefined)
        Object.defineProperty(event, 'keyCode', { value: init.keyCode });
      input().dispatchEvent(event);
    });
  };
  const type = async (text: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input(), text);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('Escape closes help first, then clears the query, and only then cancels', async () => {
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="command-bar-help-btn"]')?.click();
    });
    await type('beta');
    expect(container.querySelector('[data-testid="command-bar-help-panel"]')).not.toBeNull();

    await press('Escape');
    expect(container.querySelector('[data-testid="command-bar-help-panel"]')).toBeNull();
    expect(input().value).toBe('beta');
    expect(onCancel).not.toHaveBeenCalled();

    await press('Escape');
    expect(input().value).toBe('');
    expect(onCancel).not.toHaveBeenCalled();

    await press('Escape');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('moves aria-activedescendant with the arrow keys and executes the highlighted row', async () => {
    const first = input().getAttribute('aria-activedescendant');
    expect(first).toBeTruthy();
    expect(
      container.querySelector(`#${CSS.escape(first ?? '')}`)?.getAttribute('aria-selected'),
    ).toBe('true');

    await press('ArrowDown');
    const second = input().getAttribute('aria-activedescendant');
    expect(second).not.toBe(first);

    await press('Enter');
    expect(onExecute.mock.calls.length + onNavigate.mock.calls.length).toBe(1);
  });

  it('leaves a site prefix and a space as typed; only Tab switches to site search', async () => {
    const chip = () => container.querySelector('button[aria-label*="GitHub"]');
    await type('gh ');
    expect(input().value).toBe('gh ');
    expect(chip()).toBeNull();
    await type('gh react');
    expect(input().value).toBe('gh react');
    expect(chip()).toBeNull();

    await type('gh');
    await press('Tab');
    expect(input().value).toBe('');
    expect(chip()).not.toBeNull();
  });

  it('keeps the history answer when a space is typed while it is on the way', async () => {
    const answers = new Map<string, (items: unknown[]) => void>();
    Object.assign(chrome.history, {
      search: ({ text }: { text: string }) =>
        new Promise((resolve) => {
          answers.set(text, resolve);
        }),
    });
    const answer = async (text: string, title: string) => {
      await act(async () => {
        answers.get(text)?.([{ title, url: `https://${title}.example/`, lastVisitTime: 1 }]);
      });
    };
    await type('gi');
    await answer('gi', 'gizmo');
    await type('git');
    await type('git '); // the answer for "git" has not come yet
    await answer('git', 'gitea');

    expect(container.textContent).toContain('gitea');
    expect(container.textContent).not.toContain('gizmo');
  });

  it('renders the input even if the first history request stalls', async () => {
    vi.useFakeTimers();
    try {
      Object.assign(chrome.history, { search: () => new Promise(() => {}) });
      await act(async () =>
        root.render(
          <CommandBar
            key="cold"
            windowId={1}
            state={EMPTY_STATE}
            space={undefined}
            settings={DEFAULT_SETTINGS}
            openTabs={TABS}
            archived={[]}
            cardRef={createRef<HTMLElement>()}
            onCancel={onCancel}
            onExecute={onExecute}
            onNavigate={onNavigate}
          />,
        ),
      );
      expect(container.querySelector('input')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(160);
      });
      await type('missing');
      expect(input().value).toBe('missing');
      expect(container.textContent).toContain('missing');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says "Switch to Tab" on every open-tab row, selected or not, as Arc does', async () => {
    // The tabs belong to a Space: its name used to stand in for "Switch to Tab" when unselected.
    await act(async () => {
      root.render(
        <CommandBar
          windowId={1}
          state={{
            ...EMPTY_STATE,
            spaces: [{ id: 's1', name: 'Work', hue: 235, pinned: [], tabIds: [1, 2] }],
          }}
          space={undefined}
          settings={DEFAULT_SETTINGS}
          openTabs={TABS}
          archived={[]}
          cardRef={createRef<HTMLElement>()}
          onCancel={onCancel}
          onExecute={onExecute}
          onNavigate={onNavigate}
        />,
      );
    });
    await type('o');
    const tabRows = [...container.querySelectorAll('[data-command-item-kind="tab"]')];
    expect(tabRows.length).toBeGreaterThan(0);
    expect(tabRows.some((r) => r.getAttribute('aria-selected') !== 'true')).toBe(true);
    for (const row of tabRows) {
      expect(row.querySelector('.arcline-cmd-label')?.textContent).toBe('Switch to Tab');
    }
  });

  it('leaves keys to the IME while Japanese is being converted', async () => {
    await type('けんさく');
    // The Enter that confirms the conversion: Chrome marks it isComposing (and keyCode 229).
    await press('Enter', { isComposing: true });
    await press('Enter', { keyCode: 229 });
    // Escape cancels the conversion, arrows pick a candidate: neither belongs to the bar.
    await press('Escape', { isComposing: true });
    await press('ArrowDown', { isComposing: true });
    expect(onExecute).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(input().value).toBe('けんさく');

    // Once confirmed, Enter searches as usual.
    await press('Enter');
    expect(onExecute.mock.calls.length + onNavigate.mock.calls.length).toBe(1);
  });
});
