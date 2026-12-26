import { Check, Settings2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../shared/i18n';
import {
  BRAVE_EXT_SHORTCUTS_URL,
  BRAVE_SHORTCUTS_URL,
  getCommandKeys,
  isMacPlatform,
  newTabKeys,
  openBrowserPage,
} from '../../shared/host-browser';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

/**
 * Brave only, right before the Command Bar step: bind ⌘T to Arcline so the Command Bar opens
 * instantly instead of flashing a new tab first. Step 2 is verified from chrome.commands; step 1
 * (Brave's own "New tab" binding) can't be read by an extension, so it is instructions only.
 */
function useCommandBarOnNewTabKeys(): boolean {
  const [bound, setBound] = useState(false);
  useEffect(() => {
    const target = newTabKeys(isMacPlatform()).join('+');
    const check = () => {
      void getCommandKeys('open-command-bar').then((keys) => setBound(keys.join('+') === target));
    };
    check();
    // Re-check when the user comes back from the browser's shortcut settings.
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return bound;
}

export function ShortcutStep({ headingRef }: StepProps) {
  const t = useT();
  const bound = useCommandBarOnNewTabKeys();

  const steps = [
    {
      n: 1,
      text: t('onboarding.shortcut.step1'),
      action: t('onboarding.shortcut.open1'),
      url: BRAVE_SHORTCUTS_URL,
      testId: 'onboarding-open-brave-shortcuts',
    },
    {
      n: 2,
      text: t('onboarding.shortcut.step2'),
      action: t('onboarding.shortcut.open2'),
      url: BRAVE_EXT_SHORTCUTS_URL,
      testId: 'onboarding-open-ext-shortcuts',
    },
  ] as const;

  return (
    <StepLayout
      title={t('onboarding.shortcut.title')}
      subtitle={t('onboarding.shortcut.subtitle')}
      headingRef={headingRef}
    >
      <div className="onb-stack">
        <ol className="onb-setup-list">
          {steps.map((step) => (
            <li key={step.n} className="onb-setup-row">
              <span className="onb-num">{step.n}</span>
              <span className="onb-setup-text">{step.text}</span>
              <button
                type="button"
                className="onb-btn onb-btn-soft"
                data-testid={step.testId}
                onClick={() => void openBrowserPage(step.url)}
              >
                <Settings2 size={15} aria-hidden="true" />
                <span>{step.action}</span>
              </button>
            </li>
          ))}
        </ol>

        {bound ? (
          <p className="onb-edge-done" data-testid="onboarding-shortcut-bound" aria-live="polite">
            <Check size={18} strokeWidth={2.8} aria-hidden="true" />
            <span>{t('onboarding.shortcut.bound')}</span>
          </p>
        ) : (
          <p className="onb-hint" data-testid="onboarding-shortcut-pending">
            {t('onboarding.shortcut.pending')}
          </p>
        )}

        <p className="onb-undo">
          <Undo2 size={14} aria-hidden="true" />
          <span>{t('onboarding.shortcut.undo')}</span>
        </p>
      </div>
    </StepLayout>
  );
}
