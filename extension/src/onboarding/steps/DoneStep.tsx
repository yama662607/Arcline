import { ArrowUpRight, BookOpen, Bot, Command, PanelLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../../shared/i18n';
import { getCommandKeys, guideUrl, isMacPlatform, newTabKeys } from '../../shared/host-browser';
import { Keycaps, StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

export function DoneStep({ headingRef }: StepProps) {
  const { t } = useI18n();
  const mac = isMacPlatform();
  // The real binding, not the manifest suggestion: another extension may own the key.
  const [toggleKeys, setToggleKeys] = useState<string[] | null>(null);
  const [switcherKeys, setSwitcherKeys] = useState<string[] | null>(null);

  useEffect(() => {
    let active = true;
    void getCommandKeys('toggle-sidebar').then((keys) => {
      if (active) setToggleKeys(keys);
    });
    void getCommandKeys('open-tab-switcher').then((keys) => {
      if (active) setSwitcherKeys(keys);
    });
    return () => {
      active = false;
    };
  }, []);

  const links = [
    // All three open the in-extension guide, which stays reachable from Settings afterwards.
    { id: 'ai', icon: Bot, href: guideUrl('ai') },
    { id: 'raycast', icon: Command, href: guideUrl('raycast') },
    { id: 'guide', icon: BookOpen, href: guideUrl() },
  ] as const;

  return (
    <StepLayout title={t('onboarding.done.title')} headingRef={headingRef}>
      <div className="onb-stack">
        <ul className="onb-tiles" data-testid="onboarding-essentials">
          <li className="onb-tile">
            <span className="onb-keycap onb-keycap-wide" aria-hidden="true">
              <PanelLeft size={20} />
              <span>{t('onboarding.done.edge')}</span>
            </span>
            <span className="onb-tile-label">{t('onboarding.done.edgeLabel')}</span>
          </li>
          <li className="onb-tile">
            <Keycaps size="lg" keys={newTabKeys(mac)} />
            <span className="onb-tile-label">{t('onboarding.done.commandLabel')}</span>
          </li>
          {toggleKeys && toggleKeys.length > 0 && (
            <li className="onb-tile" data-testid="onboarding-toggle-shortcut">
              <Keycaps size="lg" keys={toggleKeys} />
              <span className="onb-tile-label">{t('onboarding.done.toggleLabel')}</span>
            </li>
          )}
          {switcherKeys && switcherKeys.length > 0 && (
            <li className="onb-tile" data-testid="onboarding-switcher-shortcut">
              <Keycaps size="lg" keys={switcherKeys} />
              <span className="onb-tile-label">{t('onboarding.done.switcherLabel')}</span>
            </li>
          )}
        </ul>

        <ul className="onb-links" data-testid="onboarding-more">
          {links.map(({ id, icon: Icon, href }) => (
            <li key={id}>
              <a className="onb-link-card" href={href} target="_blank" rel="noreferrer">
                <Icon size={20} className="onb-link-icon" aria-hidden="true" />
                <span className="onb-link-text">
                  <span className="onb-link-title">{t(`onboarding.done.${id}.title`)}</span>
                  <span className="onb-link-body">{t(`onboarding.done.${id}.body`)}</span>
                </span>
                <ArrowUpRight size={16} className="onb-link-arrow" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </StepLayout>
  );
}
