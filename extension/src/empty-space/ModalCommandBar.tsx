import { postToHost } from '../shared/frame-auth';
import { FRAME_MESSAGE } from '../core/frame-messages';
import { useCallback, useRef } from 'react';
import { CommandBar } from './CommandBar';
import type { StartPageMode } from './mode';
import { useCommandBarHost } from './use-command-bar-host';
import { useDismissLayers } from './use-dismiss';

const MODAL_MODE: StartPageMode = { kind: 'modal' };
const noop = () => undefined;

/**
 * Command Bar rendered inside the transparent iframe that the overlay content script mounts over
 * the active webpage. The host page shows through; outside click and Esc ask the overlay to close.
 */
export function ModalCommandBar() {
  const host = useCommandBarHost(MODAL_MODE, noop);
  const cardRef = useRef<HTMLElement>(null);

  useDismissLayers([
    {
      open: true,
      insideRefs: [cardRef],
      onDismiss: host.cancel,
      escape: true,
      escapeYieldsToInputs: true,
    },
  ]);

  // Reveal the iframe only once the first complete frame is painted (no flash of quick actions)
  const onReady = useCallback(() => {
    postToHost({ type: FRAME_MESSAGE.commandBarReady });
  }, []);

  return (
    <div
      data-arcline-empty-space="true"
      data-arcline-command-bar="true"
      data-arcline-command-mode="modal"
      data-start-page-mode="modal"
      data-space-name={host.space?.name ?? ''}
      className="relative flex min-h-screen w-full flex-col items-center justify-start overflow-x-hidden overflow-y-auto px-5 pt-[24vh] pb-10"
      style={{ background: 'transparent' }}
    >
      {host.loaded && (
        <div className="relative z-10 flex w-full max-w-[700px] flex-col">
          <CommandBar
            windowId={host.windowId}
            state={host.state}
            space={host.space}
            settings={host.settings}
            openTabs={host.openTabs}
            archived={host.archived}
            cardRef={cardRef}
            onCancel={host.cancel}
            onExecute={host.execute}
            onNavigate={host.navigate}
            onReady={onReady}
            listenForHostEscape
          />
        </div>
      )}
    </div>
  );
}
