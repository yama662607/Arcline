import type { ArchivedTab } from '../../core/types';
import { Archive, RotateCcw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { Translator } from '../../core/i18n';
import { useT } from '../../shared/i18n';
import { Favicon } from '../../shared/Favicon';

function formatRelativeTime(ts: number, t: Translator): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return t('settings.time.minutesAgo', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('settings.time.hoursAgo', { count: diffHr });
  return t('settings.time.daysAgo', { count: Math.floor(diffHr / 24) });
}

export function ArchiveSettings({
  active,
  archivedTabs,
  onRestoreArchived,
  onRemoveArchived,
  onClearArchive,
}: {
  active: boolean;
  archivedTabs: ArchivedTab[];
  onRestoreArchived: (id: string) => void;
  onRemoveArchived: (id: string) => void;
  onClearArchive: () => void;
}) {
  const t = useT();
  const [archiveQuery, setArchiveQuery] = useState('');
  if (!active) return null;
  const filteredArchive = archiveQuery.trim()
    ? archivedTabs.filter(
        (a) =>
          a.title.toLowerCase().includes(archiveQuery.toLowerCase()) ||
          a.url.toLowerCase().includes(archiveQuery.toLowerCase()) ||
          a.spaceName.toLowerCase().includes(archiveQuery.toLowerCase()),
      )
    : archivedTabs;

  return (
    <>
      <div className="flex items-center gap-2">
        <input
          type="search"
          value={archiveQuery}
          onChange={(e) => setArchiveQuery(e.target.value)}
          placeholder={t('settings.archive.searchPlaceholder')}
          className="h-8 flex-1 rounded-lg border px-2.5 text-[12px] outline-none focus:border-[var(--accent)]"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-canvas)',
          }}
        />
        {archivedTabs.length > 0 && (
          <button
            type="button"
            onClick={onClearArchive}
            className="flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            <Trash2 size={12} />
            <span>{t('settings.archive.clearAll')}</span>
          </button>
        )}
      </div>

      {filteredArchive.length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 py-10 text-center"
          style={{ color: 'var(--text-muted)' }}
        >
          <Archive size={22} />
          <p className="m-0">{t('settings.archive.empty')}</p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {filteredArchive.map((entry) => (
            <li
              key={entry.id}
              className="group flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <Favicon url={entry.url} title={entry.title} size={16} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium">{entry.title}</div>
                <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {entry.spaceName} ・ {formatRelativeTime(entry.archivedAt, t)}
                </div>
              </div>
              <button
                type="button"
                title={t('settings.archive.restore')}
                aria-label={t('settings.archive.restoreLabel', { title: entry.title })}
                onClick={() => onRestoreArchived(entry.id)}
                className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                title={t('settings.archive.remove')}
                aria-label={t('settings.archive.removeLabel', { title: entry.title })}
                onClick={() => onRemoveArchived(entry.id)}
                className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
