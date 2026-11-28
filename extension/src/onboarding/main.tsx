import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../sidepanel/i18n';
import '../sidepanel/styles.css';
// The real left-edge sidebar, so the guide page itself is a place to try it (as on empty-space).
import '../content/overlay';
import { OnboardingApp } from './OnboardingApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>
        <OnboardingApp />
      </I18nProvider>
    </StrictMode>,
  );
}
