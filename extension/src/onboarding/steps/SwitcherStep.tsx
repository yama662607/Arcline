import { Check, Plus, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { debugWarn } from '../../shared/debug-log';
import { useT } from '../../shared/i18n';
import {
  BRAVE_EXT_SHORTCUTS_URL,
  getCommandKeys,
  guideUrl,
  isMacPlatform,
  openBrowserPage,
  SHORTCUTS_URL,
} from '../../shared/host-browser';
import { Keycaps, StepLayout } from '../../shared/ui';
import { countSpaces } from './SpacesStep';
import type { StepProps } from './types';

/** How long the step waits for the list before suggesting the key may belong to another app. */
const NO_REACTION_HINT_MS = 12_000;

/** The bound shortcut, read again when the user comes back from the shortcuts page. */
function useSwitcherKeys(): string[] | null {
  const [keys, setKeys] = useState<string[] | null>(null);
  useEffect(() => {
    const check = () => {
      void getCommandKeys('open-tab-switcher').then(setKeys);
    };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  return keys;
}

/** How many Spaces there are: the note mentions the Space rows only when there is more than one. */
function useSpaceCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    void countSpaces().then(setCount).catch(debugWarn('onboarding: count spaces'));
  }, []);
  return count;
}

/** Other tabs in this window, so there is somewhere to switch to. */
function useOtherTabCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    const check = () => {
      chrome.tabs
        .query({ currentWindow: true })
        .then((tabs) => setCount(Math.max(0, tabs.length - 1)))
        .catch(debugWarn('onboarding: count tabs'));
    };
    check();
    chrome.tabs.onCreated.addListener(check);
    chrome.tabs.onRemoved.addListener(check);
    chrome.tabs.onDetached.addListener(check);
    chrome.tabs.onAttached.addListener(check);
    return () => {
      chrome.tabs.onCreated.removeListener(check);
      chrome.tabs.onRemoved.removeListener(check);
      chrome.tabs.onDetached.removeListener(check);
      chrome.tabs.onAttached.removeListener(check);
    };
  }, []);
  return count;
}

/**
 * What the user has done with the real switcher on this page: opened the list here (the content
 * script mounts its frame host on this document), then gone to another tab and come back to this
 * one. Tab activation, not page visibility: it is what the switcher changes.
 */
function useSwitcherPractice(): { opened: boolean; returned: boolean } {
  const [opened, setOpened] = useState(false);
  const [returned, setReturned] = useState(false);
  const leftAfterOpening = useRef(false);

  useEffect(() => {
    if (opened) return;
    const seen = () => {
      if (document.querySelector('[data-arcline-tab-switcher]')) setOpened(true);
    };
    const observer = new MutationObserver(seen);
    observer.observe(document.documentElement, { childList: true });
    seen();
    return () => observer.disconnect();
  }, [opened]);

  useEffect(() => {
    if (!opened || returned) return;
    let ownTabId: number | undefined;
    let ownWindowId: number | undefined;
    chrome.tabs
      .getCurrent()
      .then((tab) => {
        ownTabId = tab?.id;
        ownWindowId = tab?.windowId;
      })
      .catch(debugWarn('onboarding: own tab'));
    const onActivated = ({ tabId, windowId }: { tabId: number; windowId: number }) => {
      if (ownTabId === undefined || windowId !== ownWindowId) return;
      if (tabId !== ownTabId) leftAfterOpening.current = true;
      else if (leftAfterOpening.current) setReturned(true);
    };
    chrome.tabs.onActivated.addListener(onActivated);
    return () => chrome.tabs.onActivated.removeListener(onActivated);
  }, [opened, returned]);

  return { opened, returned };
}

function Done({ done }: { done: boolean }) {
  return done ? (
    <span className="onb-num onb-num-done" aria-hidden="true">
      <Check size={14} strokeWidth={3} />
    </span>
  ) : null;
}

export function SwitcherStep({ headingRef, isBrave }: StepProps & { isBrave: boolean }) {
  const t = useT();
  const mac = isMacPlatform();
  const keys = useSwitcherKeys();
  const otherTabs = useOtherTabCount();
  const { opened, returned } = useSwitcherPractice();
  const spaceCount = useSpaceCount();
  const [waitedLong, setWaitedLong] = useState(false);

  const bound = keys !== null && keys.length > 0;
  const joined = bound ? keys.join(mac ? '' : '+') : '';
  const mod = bound ? keys.slice(0, -1).join(mac ? '' : '+') : '';
  const key = bound ? (keys.at(-1) ?? '') : '';

  useEffect(() => {
    if (!bound || opened) return;
    const timer = window.setTimeout(() => setWaitedLong(true), NO_REACTION_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [bound, opened]);

  const openShortcuts = (
    <button
      type="button"
      className="onb-btn onb-btn-soft"
      data-testid="onboarding-switcher-shortcuts"
      onClick={() => void openBrowserPage(isBrave ? BRAVE_EXT_SHORTCUTS_URL : SHORTCUTS_URL)}
    >
      <Settings2 size={15} aria-hidden="true" />
      <span>{t('onboarding.switcher.openShortcuts')}</span>
    </button>
  );

  return (
    <StepLayout
      title={
        bound
          ? t('onboarding.switcher.title', { keys: joined })
          : t('onboarding.switcher.titleUnbound')
      }
      subtitle={bound ? t('onboarding.switcher.subtitle', { mod, key }) : undefined}
      headingRef={headingRef}
    >
      <div className="onb-stack">
        {keys !== null && !bound && (
          <ol className="onb-setup-list">
            <li className="onb-setup-row" data-testid="onboarding-switcher-unbound">
              <span className="onb-setup-text">{t('onboarding.switcher.unbound')}</span>
              {openShortcuts}
            </li>
          </ol>
        )}

        {bound && (
          <>
            <Keycaps size="lg" keys={keys} />
            <ol className="onb-setup-list" data-testid="onboarding-switcher-practice">
              <li className="onb-setup-row" data-done={opened || undefined}>
                {opened ? <Done done /> : <span className="onb-num">1</span>}
                <span className="onb-setup-text">
                  {t('onboarding.switcher.try1', { mod, key })}
                </span>
              </li>
              <li className="onb-setup-row" data-done={returned || undefined}>
                {returned ? <Done done /> : <span className="onb-num">2</span>}
                <span className="onb-setup-text">
                  {t('onboarding.switcher.try2', { mod, keys: joined })}
                </span>
                {otherTabs === 0 && (
                  <button
                    type="button"
                    className="onb-btn onb-btn-soft"
                    data-testid="onboarding-switcher-practice-tab"
                    onClick={() =>
                      void chrome.tabs
                        .create({ url: guideUrl(), active: false })
                        .catch(debugWarn('onboarding: practice tab'))
                    }
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>{t('onboarding.switcher.practiceTab')}</span>
                  </button>
                )}
              </li>
            </ol>

            {returned ? (
              <p
                className="onb-edge-done"
                data-testid="onboarding-switcher-tried"
                aria-live="polite"
              >
                <Check size={18} strokeWidth={2.8} aria-hidden="true" />
                <span>{t('onboarding.switcher.tried')}</span>
              </p>
            ) : (
              spaceCount !== null && (
                <p className="onb-hint onb-hint-narrow" data-testid="onboarding-switcher-more">
                  {/* The Space rows only once there is more than one Space: a fresh install has just Main. */}
                  {t(
                    (spaceCount ?? 0) > 1
                      ? 'onboarding.switcher.moreSpaces'
                      : 'onboarding.switcher.more',
                    {
                      key,
                      close: mac ? '⌫' : 'Backspace',
                    },
                  )}
                </p>
              )
            )}

            {waitedLong && !opened && (
              <div className="onb-setup-row" data-testid="onboarding-switcher-no-reaction">
                <span className="onb-setup-text">
                  {t('onboarding.switcher.noReaction', { keys: joined })}
                </span>
                {openShortcuts}
              </div>
            )}
          </>
        )}
      </div>
    </StepLayout>
  );
}
