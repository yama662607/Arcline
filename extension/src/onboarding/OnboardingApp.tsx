import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LanguagePreference } from '../core/types';
import { useI18n } from '../shared/i18n';
import {
  finishOnboarding,
  ONBOARDING_PROGRESS_KEY,
  ONBOARDING_SPACES_KEY,
  readProgress,
  saveProgress,
} from './progress';
import { detectBrave } from '../shared/host-browser';
import { BraveStep } from './steps/BraveStep';
import { CommandStep } from './steps/CommandStep';
import { DoneStep } from './steps/DoneStep';
import { EdgeStep } from './steps/EdgeStep';
import { ImportStep } from './steps/ImportStep';
import { ShortcutStep } from './steps/ShortcutStep';
import { SpacesStep } from './steps/SpacesStep';
import { SwitcherStep } from './steps/SwitcherStep';
import { WelcomeStep } from './steps/WelcomeStep';
import { Segmented } from '../shared/ui';
import { type StepId, useAppearance } from '../shared/use-appearance';
import './onboarding.css';

/** Only the steps this user needs: import only for Arc users, Brave tidy-up only on Brave. */
function stepsFor(usedArc: boolean, isBrave: boolean): StepId[] {
  const list: StepId[] = ['welcome'];
  if (usedArc) list.push('import');
  list.push('edge');
  // Right after the sidebar first shows: what the Space name and the dots at its bottom are for.
  list.push('spaces');
  // Brave: bind ⌘T to Arcline before trying it, otherwise ⌘T flashes a new tab first.
  if (isBrave) list.push('shortcut');
  list.push('command');
  // Right after the Command Bar: the other everyday key, tried on this page.
  list.push('switcher');
  if (isBrave) list.push('brave');
  list.push('done');
  return list;
}

/**
 * How far the step content must move right so the real sidebar (the overlay on this page) does
 * not cover it: on a narrow window an open sidebar would hide the instructions the user is
 * following. 0 while the sidebar is hidden or there is room.
 */
function useSidebarInset(mainRef: React.RefObject<HTMLElement | null>): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const panel = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector('[data-arcline-panel]');
      const right = panel?.getBoundingClientRect().right ?? 0;
      const main = mainRef.current;
      if (!main || right <= 0) {
        setInset(0);
        return;
      }
      // A dialog in the sidebar widens its frame to the whole window: keep what we had.
      if (right >= window.innerWidth - 1) return;
      // The main column's left edge without any inset: its padding is the inset itself.
      const left = main.getBoundingClientRect().left;
      setInset(Math.max(0, Math.round(right + 16 - left)));
    }, 200);
    return () => window.clearInterval(timer);
  }, [mainRef]);
  return inset;
}

export function OnboardingApp() {
  const { t, preference, setPreference } = useI18n();
  /** null until the user answers "Have you been using Arc?". */
  const [usedArc, setUsedArc] = useState<boolean | null>(null);
  const [isBrave, setIsBrave] = useState(false);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');
  const [finishing, setFinishing] = useState(false);
  const [imported, setImported] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);
  const mainRef = useRef<HTMLElement>(null);
  const sidebarInset = useSidebarInset(mainRef);
  // Nothing is saved until Brave detection and the saved position are both known.
  const [restored, setRestored] = useState(false);
  const [braveKnown, setBraveKnown] = useState(false);
  /** The user moved before the saved position was read: their choice wins over the restore. */
  const movedRef = useRef(false);
  /** Another guide tab finished: this one must not write its position back. */
  const [savingStopped, setSavingStopped] = useState(false);

  const steps = useMemo(() => stepsFor(usedArc === true, isBrave), [usedArc, isBrave]);
  const lastIndex = steps.length - 1;
  const stepId = steps[Math.min(index, lastIndex)] ?? 'welcome';
  useAppearance(stepId);

  useEffect(() => {
    let active = true;
    void detectBrave().then((brave) => {
      if (!active) return;
      setIsBrave(brave);
      setBraveKnown(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Carry on where the guide was left (a reload, a closed tab, a browser restart), by step id: the
  // list differs between users, and a step that no longer exists falls back to the start.
  useEffect(() => {
    if (!braveKnown || restored) return;
    let active = true;
    void readProgress().then((saved) => {
      if (!active) return;
      if (saved && saved.step !== 'welcome' && !movedRef.current) {
        const list = stepsFor(saved.usedArc === true, isBrave);
        const at = list.indexOf(saved.step as StepId);
        if (at > 0) {
          setUsedArc(saved.usedArc);
          setIndex(at);
        }
      }
      setRestored(true);
    });
    return () => {
      active = false;
    };
  }, [braveKnown, restored, isBrave]);

  useEffect(() => {
    if (restored && !savingStopped) saveProgress({ step: stepId, usedArc });
  }, [restored, savingStopped, stepId, usedArc]);

  // Finishing (here or in another guide tab) removes the saved position; from then on this tab
  // keeps quiet, or the next guide would resume a finished one.
  useEffect(() => {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const change = changes[ONBOARDING_PROGRESS_KEY];
      if (area === 'local' && change && change.newValue === undefined) setSavingStopped(true);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  const goTo = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(lastIndex, next));
      setDirection(clamped >= index ? 'forward' : 'backward');
      setIndex(clamped);
    },
    [index, lastIndex],
  );

  const choose = (arc: boolean) => {
    movedRef.current = true;
    // A guide started from Welcome starts its Spaces practice afresh too.
    chrome.storage.session.remove(ONBOARDING_SPACES_KEY).catch(() => undefined);
    setUsedArc(arc);
    setDirection('forward');
    setIndex(1);
  };

  const finish = async () => {
    setFinishing(true);
    await finishOnboarding();
    setFinishing(false);
  };

  // Move focus to the new step's heading (screen readers, keyboard users) and reset scroll.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    scrollRef.current?.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [stepId]);

  const stepProps = { headingRef };
  const isWelcome = stepId === 'welcome';
  const isLast = index >= lastIndex;
  const skipping = stepId === 'import' && !imported;

  return (
    <div ref={scrollRef} className="onb-root" data-testid="onboarding-root" data-step={stepId}>
      <div className="onb-bg" aria-hidden="true" />

      <div className="onb-shell">
        <header className="onb-topbar">
          <div className="onb-brand">
            <span className="onb-logo" aria-hidden="true">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              >
                <path d="M4.5 19C5 9 9 4.5 12 4.5S19 9 19.5 19" />
                <path d="M9 19c.3-4 1.4-6.5 3-6.5s2.7 2.5 3 6.5" opacity="0.6" />
              </svg>
            </span>
            <span>Arcline</span>
          </div>
          <Segmented<LanguagePreference>
            label={t('onboarding.language.label')}
            value={preference}
            onChange={(value) => void setPreference(value)}
            testId="onboarding-language-toggle"
            options={[
              { value: 'auto', label: t('onboarding.language.auto') },
              { value: 'en', label: t('onboarding.language.en') },
              { value: 'ja', label: t('onboarding.language.ja') },
            ]}
          />
        </header>

        <main
          key={stepId}
          ref={mainRef}
          style={sidebarInset > 0 ? { paddingLeft: sidebarInset } : undefined}
          className={`onb-main ${direction === 'forward' ? 'onb-enter-forward' : 'onb-enter-backward'}`}
          data-testid={`onboarding-step-${stepId}`}
        >
          {stepId === 'welcome' && <WelcomeStep {...stepProps} onChoose={choose} />}
          {stepId === 'import' && (
            <ImportStep
              {...stepProps}
              imported={imported}
              onImported={() => {
                setImported(true);
                goTo(index + 1);
              }}
            />
          )}
          {stepId === 'edge' && <EdgeStep {...stepProps} />}
          {stepId === 'spaces' && <SpacesStep {...stepProps} />}
          {stepId === 'shortcut' && <ShortcutStep {...stepProps} />}
          {stepId === 'command' && <CommandStep {...stepProps} showFlickerLink={!isBrave} />}
          {stepId === 'switcher' && <SwitcherStep {...stepProps} isBrave={isBrave} />}
          {stepId === 'brave' && <BraveStep {...stepProps} />}
          {stepId === 'done' && <DoneStep {...stepProps} />}
        </main>

        <footer className="onb-bottombar">
          <div>
            {!isWelcome && (
              <button
                type="button"
                className="onb-btn onb-btn-ghost"
                data-testid="onboarding-back"
                onClick={() => goTo(index - 1)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{t('onboarding.nav.back')}</span>
              </button>
            )}
          </div>

          <ol
            className="onb-dots"
            aria-label={t('onboarding.nav.progress', { current: index + 1, total: steps.length })}
          >
            {steps.map((id, i) => (
              <li key={id} data-state={i === index ? 'current' : i < index ? 'done' : 'todo'} />
            ))}
          </ol>

          <div className="onb-bottombar-end">
            {!isWelcome && (
              <button
                type="button"
                className={`onb-btn ${skipping ? 'onb-btn-soft' : 'onb-btn-primary'}`}
                data-testid="onboarding-next"
                onClick={() => (isLast ? void finish() : goTo(index + 1))}
                disabled={finishing}
              >
                <span>
                  {isLast
                    ? t('onboarding.nav.finish')
                    : skipping
                      ? t('onboarding.nav.skip')
                      : t('onboarding.nav.next')}
                </span>
                {isLast ? (
                  <Check size={16} aria-hidden="true" />
                ) : (
                  <ArrowRight size={16} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
