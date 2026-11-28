import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../content/overlay';
import { verifyFramedAccess } from '../core/frame-auth';
import { I18nProvider } from '../sidepanel/i18n';
import '../sidepanel/styles.css';
import { ModalCommandBar } from './ModalCommandBar';
import { parseStartPageMode } from './mode';
import { StartPage } from './StartPage';

const mode = parseStartPageMode(window.location.search);

if (mode.kind === 'modal') {
  // Prevent Chromium's iframe color-scheme mismatch rule from painting an opaque canvas over
  // light-mode host webpages when OS Dark Mode is active. Both the parent <iframe class="arcline-cmd-frame">
  // and this modal document declare color-scheme: light while the floating card itself stays dark.
  // Applied synchronously before React / token verification to avoid any flash.
  document.querySelector('meta[name="color-scheme"]')?.remove();
  document.documentElement.style.colorScheme = 'light';
  document.documentElement.style.background = 'transparent';
  document.body?.style.setProperty('background', 'transparent');
}

const rootEl = document.getElementById('root');
if (rootEl) {
  const mount = () => {
    createRoot(rootEl).render(
      <StrictMode>
        <I18nProvider>
          {mode.kind === 'modal' ? <ModalCommandBar /> : <StartPage mode={mode} />}
        </I18nProvider>
      </StrictMode>,
    );
  };
  if (window.top === window) {
    mount();
  } else {
    void verifyFramedAccess('modal').then((allowed) => {
      if (allowed) mount();
    });
  }
}
