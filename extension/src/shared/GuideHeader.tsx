import type { LanguagePreference } from '../core/types';
import { useI18n } from './i18n';
import { Segmented } from './ui';

export function GuideHeader({
  subtitle,
  languageTestId,
}: {
  subtitle?: string;
  languageTestId?: string;
}) {
  const { t, preference, setPreference } = useI18n();
  return (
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
        {subtitle && <span className="gd-muted">{subtitle}</span>}
      </div>
      <Segmented<LanguagePreference>
        label={t('onboarding.language.label')}
        value={preference}
        onChange={(value) => void setPreference(value)}
        testId={languageTestId}
        options={[
          { value: 'auto', label: t('onboarding.language.auto') },
          { value: 'en', label: t('onboarding.language.en') },
          { value: 'ja', label: t('onboarding.language.ja') },
        ]}
      />
    </header>
  );
}
