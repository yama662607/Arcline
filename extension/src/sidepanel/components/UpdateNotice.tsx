import { useEffect, useState } from 'react';
import type { BrowserCommand } from '../../core/browser-commands';
import { debugWarn } from '../../shared/debug-log';
import { IS_MAC } from '../../core/platform';
import { lostSpaceKeys, UPDATE_NOTICE_KEY } from '../../core/update-notice';
import { useT } from '../../shared/i18n';

interface Bound {
  /** The Tab Switcher's key; empty when it has none. */
  switcher: string;
  /** The Space keys that no longer do anything; empty when none. */
  lostSpaces: string;
}

/** Shown once after an update: the Tab Switcher is new, and it pictures the pages looked at. */
export function UpdateNotice({
  picturesOn,
  onTurnOffPictures,
}: {
  picturesOn: boolean;
  onTurnOffPictures: () => void;
}) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [bound, setBound] = useState<Bound | null>(null);

  useEffect(() => {
    const read = () =>
      void chrome.storage.local
        .get(UPDATE_NOTICE_KEY)
        .then((stored) => setPending(stored[UPDATE_NOTICE_KEY] === true))
        .catch(debugWarn('notice: read'));
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && UPDATE_NOTICE_KEY in changes) read();
    };
    read();
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    if (!pending) return;
    void chrome.commands
      .getAll()
      .then((list) => {
        const of = (name: BrowserCommand) => list.find((c) => c.name === name)?.shortcut ?? '';
        setBound({
          switcher: of('open-tab-switcher'),
          lostSpaces: lostSpaceKeys(of('previous-space'), of('next-space'), IS_MAC),
        });
      })
      .catch(debugWarn('notice: commands'));
  }, [pending]);

  if (!pending || !bound) return null;

  const close = () =>
    void chrome.storage.local.remove(UPDATE_NOTICE_KEY).catch(debugWarn('notice: close'));
  const button =
    'cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]';

  return (
    <section
      data-testid="update-notice"
      aria-label={t('sidebar.updateNotice.title')}
      className="mx-2 mb-1 flex flex-col gap-1.5 rounded-lg border p-2.5 text-[11.5px] leading-[1.55]"
      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
    >
      <strong className="text-[12px]">{t('sidebar.updateNotice.title')}</strong>
      <p className="m-0">
        {bound.switcher
          ? t('sidebar.updateNotice.body', { keys: bound.switcher })
          : t('sidebar.updateNotice.unbound')}
      </p>
      {picturesOn && <p className="m-0">{t('sidebar.updateNotice.pictures')}</p>}
      {bound.lostSpaces && (
        <p className="m-0" style={{ color: 'var(--text-muted)' }}>
          {t('sidebar.updateNotice.spaces', { keys: bound.lostSpaces })}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        {picturesOn && (
          <button
            type="button"
            className={button}
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            onClick={() => {
              onTurnOffPictures();
              close();
            }}
          >
            {t('sidebar.updateNotice.off')}
          </button>
        )}
        <button
          type="button"
          className={button}
          style={{ borderColor: 'var(--accent)' }}
          onClick={close}
        >
          {t('sidebar.updateNotice.ok')}
        </button>
      </div>
    </section>
  );
}
