import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../content/overlay';
import { I18nProvider } from '../sidepanel/i18n';
import '../sidepanel/styles.css';
import { parseStartPageMode } from './mode';
import { StartPage } from './StartPage';

const parsed = parseStartPageMode(window.location.search);
// The iframe modal moved to command-bar.html; a stale `?mode=modal` URL falls back to New Tab.
const mode = parsed.kind === 'modal' ? ({ kind: 'newtab' } as const) : parsed;

const rootEl = document.getElementById('root');
// The start page is a top-level tab or popup window only; it is never framed.
if (rootEl && window.top === window) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>
        <StartPage mode={mode} />
      </I18nProvider>
    </StrictMode>,
  );
}
