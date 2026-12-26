import { ArrowRight, PackageOpen, Sparkles } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

interface WelcomeStepProps extends StepProps {
  onChoose: (usedArc: boolean) => void;
}

/** One question: it decides whether the Arc import step appears at all. */
export function WelcomeStep({ headingRef, onChoose }: WelcomeStepProps) {
  const t = useT();
  const choices = [
    { arc: true, icon: PackageOpen, label: t('onboarding.welcome.arc'), id: 'arc' },
    { arc: false, icon: Sparkles, label: t('onboarding.welcome.fresh'), id: 'fresh' },
  ] as const;

  return (
    <StepLayout
      title={t('onboarding.welcome.title')}
      subtitle={t('onboarding.welcome.subtitle')}
      headingRef={headingRef}
    >
      <div className="onb-choices">
        {choices.map(({ arc, icon: Icon, label, id }) => (
          <button
            key={id}
            type="button"
            className="onb-choice"
            data-testid={`onboarding-choice-${id}`}
            onClick={() => onChoose(arc)}
          >
            <Icon size={28} className="onb-choice-icon" aria-hidden="true" />
            <span className="onb-choice-label">{label}</span>
            <ArrowRight size={20} className="onb-choice-arrow" aria-hidden="true" />
          </button>
        ))}
      </div>
    </StepLayout>
  );
}
