/**
 * Entry for the Command Bar iframe that the overlay content script mounts over webpages
 * (`command-bar.html`). Unlike the start page it loads no overlay content script, wallpaper store or
 * page background, only the card.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FRAME_MESSAGE } from '../core/frame-messages';
import { verifyFramedAccess } from '../shared/frame-auth';
import { ModalCommandBar } from '../empty-space/ModalCommandBar';
import { I18nProvider } from '../shared/i18n';
import '../sidepanel/styles.css';

// Prevent Chromium's iframe color-scheme mismatch rule from painting an opaque canvas over
// light-mode host webpages when OS Dark Mode is active. Both the parent <iframe class="arcline-cmd-frame">
// and this document declare color-scheme: light while the floating card itself stays dark.
// Applied synchronously before React / token verification to avoid any flash.
document.querySelector('meta[name="color-scheme"]')?.remove();
document.documentElement.style.colorScheme = 'light';
document.documentElement.style.background = 'transparent';
document.body?.style.setProperty('background', 'transparent');

const rootEl = document.getElementById('root');
// Only ever mounted inside the overlay iframe with a valid frame token
if (rootEl && window.parent !== window) {
  void verifyFramedAccess('modal').then((allowed) => {
    if (!allowed) {
      if (window.parent !== window) {
        window.parent.postMessage({ type: FRAME_MESSAGE.commandBarAuthFailed }, '*');
      }
      return;
    }
    createRoot(rootEl).render(
      <StrictMode>
        <I18nProvider>
          <ModalCommandBar />
        </I18nProvider>
      </StrictMode>,
    );
  });
}
