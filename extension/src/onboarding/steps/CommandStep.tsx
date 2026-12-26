import { Clock, Globe, Search, Sparkles, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildCommandBarResults,
  type CommandBarHistoryEntry,
  type CommandBarItem,
  type CommandBarTab,
  type SiteSearchId,
} from '../../core/command-bar';
import { isImeComposing } from '../../core/ime';
import type { Favorite } from '../../core/types';
import { useT } from '../../shared/i18n';
import { openRealCommandBar } from '../progress';
import { guideUrl, isMacPlatform, newTabKeys } from '../../shared/host-browser';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

const DEMO_TABS: readonly CommandBarTab[] = [
  {
    id: 1,
    windowId: 1,
    title: 'Building Fast MV3 Sidebars',
    url: 'https://developer.chrome.com/docs/extensions',
  },
  { id: 2, windowId: 1, title: 'OKLCH Color Picker & Converter', url: 'https://oklch.com' },
];

const DEMO_FAVORITES: readonly Favorite[] = [
  { id: 'f1', title: 'GitHub', url: 'https://github.com' },
  { id: 'f2', title: 'Linear', url: 'https://linear.app' },
];

const DEMO_HISTORY: readonly CommandBarHistoryEntry[] = [
  {
    title: 'Playwright Testing Docs',
    url: 'https://playwright.dev/docs/intro',
    lastVisitTime: Date.now() - 3600_000,
    visitCount: 8,
  },
];

function itemIcon(kind: CommandBarItem['kind']) {
  switch (kind) {
    case 'tab':
      return <Globe size={15} aria-hidden="true" />;
    case 'favorite':
      return <Star size={15} aria-hidden="true" />;
    case 'history':
      return <Clock size={15} aria-hidden="true" />;
    case 'quickAction':
      return <Sparkles size={15} aria-hidden="true" />;
    default:
      return <Search size={15} aria-hidden="true" />;
  }
}

export function CommandStep({
  headingRef,
  showFlickerLink,
}: StepProps & { showFlickerLink: boolean }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [siteSearchId, setSiteSearchId] = useState<SiteSearchId | undefined>(undefined);
  const keys = newTabKeys(isMacPlatform()).join(isMacPlatform() ? '' : '+');

  const result = useMemo(
    () =>
      buildCommandBarResults({
        query,
        openTabs: DEMO_TABS,
        favorites: DEMO_FAVORITES,
        spaces: [],
        history: DEMO_HISTORY,
        archived: [],
        searchEngine: 'google',
        activeSiteSearchId: siteSearchId,
        limit: 4,
      }),
    [query, siteSearchId],
  );

  // With a site picked, ask for the words, as the real Command Bar does.
  const hint = result.activeSiteSearch
    ? t('commandBar.sitePlaceholder', { site: result.activeSiteSearch.label })
    : t('onboarding.command.placeholder');

  return (
    <StepLayout
      title={t('onboarding.command.title', { keys })}
      subtitle={t('onboarding.command.subtitle')}
      headingRef={headingRef}
    >
      <div className="onb-stack">
        <div className="onb-cmd" data-testid="onboarding-command-mock">
          <div className="onb-cmd-input">
            <Search size={19} aria-hidden="true" />
            {result.activeSiteSearch && (
              <span
                className="onb-cmd-site"
                data-testid="onboarding-command-site"
                style={{ backgroundColor: result.activeSiteSearch.accent }}
              >
                {result.activeSiteSearch.label}
              </span>
            )}
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                // Tab picks the suggested site, as in the Command Bar; else it moves focus.
                if (e.key === 'Tab' && !e.shiftKey && result.siteSearchSuggestion) {
                  e.preventDefault();
                  setSiteSearchId(result.siteSearchSuggestion.id);
                  setQuery('');
                } else if (e.key === 'Backspace' && !query) {
                  setSiteSearchId(undefined);
                }
              }}
              placeholder={hint}
              aria-label={hint}
              data-testid="onboarding-command-input"
            />
          </div>
          <ul className="onb-cmd-list">
            {result.items.map((item, idx) => (
              <li
                key={item.id}
                className="onb-cmd-row"
                data-active={idx === 0}
                data-demo-kind={item.kind}
              >
                <span className="onb-cmd-icon">{itemIcon(item.kind)}</span>
                <span className="onb-cmd-title">
                  {item.kind === 'siteSearch'
                    ? `${item.subtitle}: ${item.term || '…'}`
                    : item.title}
                </span>
                <span className="onb-cmd-badge">{t(`commandBar.badge.${item.badge}`)}</span>
              </li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          className="onb-btn onb-btn-accent onb-btn-lg"
          data-testid="onboarding-try-command-bar"
          onClick={() => void openRealCommandBar()}
        >
          <Search size={17} aria-hidden="true" />
          <span>{t('onboarding.command.try')}</span>
        </button>
        {showFlickerLink && (
          <a
            className="onb-quiet-link"
            href={guideUrl('flicker')}
            target="_blank"
            rel="noreferrer"
            data-testid="onboarding-flicker-link"
          >
            {t('onboarding.command.flicker')}
          </a>
        )}
      </div>
    </StepLayout>
  );
}
