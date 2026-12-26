import { ArrowLeft, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../shared/i18n';
import { EdgeMock } from '../EdgeMock';
import { getCommandKeys, isMacPlatform } from '../../shared/host-browser';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

/**
 * True once the real overlay sidebar (content/overlay, loaded on this page) has slid in.
 * Reads the overlay's own panel position, so it only reports what actually happened.
 */
function useRealSidebarOpened(): boolean {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (opened) return;
    const timer = window.setInterval(() => {
      const panel = document
        .getElementById('arcline-overlay-host')
        ?.shadowRoot?.querySelector('[data-arcline-panel]');
      if (panel && panel.getBoundingClientRect().right > 0) setOpened(true);
    }, 200);
    return () => window.clearInterval(timer);
  }, [opened]);
  return opened;
}

export function EdgeStep({ headingRef }: StepProps) {
  const t = useT();
  const opened = useRealSidebarOpened();
  // The real binding (⌃G unless changed); nothing is said about docking when there is none.
  const [dockKeys, setDockKeys] = useState<string[]>([]);
  useEffect(() => {
    void getCommandKeys('toggle-sidebar').then(setDockKeys);
  }, []);

  return (
    <StepLayout
      title={t('onboarding.edge.title')}
      subtitle={t('onboarding.edge.subtitle')}
      headingRef={headingRef}
    >
      <div className="onb-stack">
        <div className="onb-edge-figure">
          <EdgeMock />
        </div>
        {opened && (
          <p className="onb-edge-done" data-testid="onboarding-edge-tried" aria-live="polite">
            <Check size={18} strokeWidth={2.8} aria-hidden="true" />
            <span>
              {dockKeys.length > 0
                ? t('onboarding.edge.triedDock', {
                    keys: dockKeys.join(isMacPlatform() ? '' : '+'),
                  })
                : t('onboarding.edge.tried')}
            </span>
          </p>
        )}
      </div>
      {/* Points at the real left edge of this page, where the actual sidebar appears. Portalled to
          <body> because the step's enter animation (transform) would otherwise anchor it. */}
      {!opened &&
        createPortal(
          <div className="onb-edge-cue" aria-hidden="true">
            <ArrowLeft size={40} strokeWidth={2.4} />
          </div>,
          document.body,
        )}
    </StepLayout>
  );
}
