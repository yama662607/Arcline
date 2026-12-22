import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandStep } from './CommandStep';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Start Guide Command Bar demo', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <CommandStep headingRef={createRef<HTMLHeadingElement>()} showFlickerLink={false} />,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const input = () => {
    const el = container.querySelector<HTMLInputElement>(
      '[data-testid="onboarding-command-input"]',
    );
    if (!el) throw new Error('demo input not rendered');
    return el;
  };
  const chip = () => container.querySelector('[data-testid="onboarding-command-site"]');
  const type = async (text: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input(), text);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const tab = async (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
      ...init,
    });
    await act(async () => {
      input().dispatchEvent(event);
    });
    return event;
  };

  it('leaves Tab to an input method that is converting', async () => {
    await type('y');
    const event = await tab({ isComposing: true });
    expect(event.defaultPrevented).toBe(false);
    expect(chip()).toBeNull();
    expect(input().value).toBe('y');
  });

  it('asks for the search words once Tab has picked the site', async () => {
    const hint = input().placeholder;
    await type('gh');
    await tab();
    expect(chip()?.textContent).toBe('GitHub');
    expect(input().value).toBe('');
    expect(input().placeholder).not.toBe(hint);
    expect(input().placeholder).toContain('GitHub');
    expect(input().getAttribute('aria-label')).toContain('GitHub');
  });
});
