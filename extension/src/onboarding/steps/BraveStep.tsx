import { ExternalLink, PanelRightClose } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useT } from '../../shared/i18n';
import { BRAVE_APPEARANCE_URL, copyText, openBrowserPage } from '../../shared/host-browser';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

/** Brave only. A picture of the finished settings, so nothing has to be read or memorised. */
export function BraveStep({ headingRef }: StepProps) {
  const t = useT();
  const [fallback, setFallback] = useState(false);

  const open = async () => {
    setFallback(false);
    if (await openBrowserPage(BRAVE_APPEARANCE_URL)) return;
    await copyText(BRAVE_APPEARANCE_URL);
    setFallback(true);
  };

  return (
    <StepLayout
      title={t('onboarding.brave.title')}
      subtitle={t('onboarding.brave.subtitle')}
      headingRef={headingRef}
    >
      <div className="onb-stack">
        <figure className="onb-settings" data-testid="onboarding-settings-mock">
          <Group title={t('onboarding.brave.tabs')}>
            <Row n={1} label={t('onboarding.brave.verticalTabs')}>
              <Toggle label={t('onboarding.brave.on')} />
            </Row>
            <Row n={2} label={t('onboarding.brave.hideCollapsed')}>
              <Toggle label={t('onboarding.brave.on')} />
            </Row>
            <Row n={3} label={t('onboarding.brave.showRight')}>
              <Toggle label={t('onboarding.brave.on')} />
            </Row>
          </Group>
          <Group title={t('onboarding.brave.sidebar')}>
            <Row n={4} label={t('onboarding.brave.showSidebar')}>
              <span className="onb-select">{t('onboarding.brave.never')}</span>
            </Row>
            <Row n={5} label={t('onboarding.brave.panelPosition')}>
              <span className="onb-select">{t('onboarding.brave.left')}</span>
            </Row>
          </Group>
          <div className="onb-settings-group">
            <Row n={6} label={t('onboarding.brave.collapse')}>
              <PanelRightClose size={18} className="onb-settings-icon" aria-hidden="true" />
            </Row>
          </div>
        </figure>
        <button
          type="button"
          className="onb-btn onb-btn-accent onb-btn-lg"
          data-testid="onboarding-open-settings"
          onClick={() => void open()}
        >
          <ExternalLink size={17} aria-hidden="true" />
          <span>{t('onboarding.brave.open')}</span>
        </button>
        {fallback && <output className="onb-hint">{t('onboarding.brave.copied')}</output>}
      </div>
    </StepLayout>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="onb-settings-section">
      <span className="onb-settings-label">{title}</span>
      <div className="onb-settings-group">{children}</div>
    </div>
  );
}

function Row({ n, label, children }: { n: number; label: string; children: ReactNode }) {
  return (
    <div className="onb-settings-row">
      <span className="onb-num">{n}</span>
      <span className="onb-settings-name">{label}</span>
      {children}
    </div>
  );
}

function Toggle({ label }: { label: string }) {
  return <span className="onb-toggle" role="img" aria-label={label} />;
}
