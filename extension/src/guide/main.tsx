import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '../sidepanel/i18n';
import '../sidepanel/styles.css';
// The real left-edge sidebar, so the guide is also a place to try it.
import '../content/overlay';
import { GuideApp } from './GuideApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>
        <GuideApp />
      </I18nProvider>
    </StrictMode>,
  );
}
