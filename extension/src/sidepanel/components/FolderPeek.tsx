import { Folder, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { debugFallback } from '../../shared/debug-log';
import type { MessageKey } from '../../core/i18n';
import type { LiveTab, PinnedFolder, PinnedNode } from '../../core/types';
import { useT } from '../../shared/i18n';
import { peekAge, type PeekAge } from './folder-peek';
import { Favicon } from '../../shared/Favicon';
import { isImeComposing } from '../../core/ime';

/** Width of the preview card; callers use it to check the preview fits beside the sidebar. */
export const FOLDER_PEEK_WIDTH = 280;

interface FolderPeekProps {
  folder: PinnedFolder;
  anchorTop: number;
  left: number;
  tabs: Map<number, LiveTab>;
  onOpenPin: (pinId: string) => void;
  onShowFolder: (folder: PinnedFolder, top: number) => void;
  onClose: () => void;
  closing?: boolean;
}

function ageLabel(
  t: (key: MessageKey, vars?: Record<string, string | number>) => string,
  age: PeekAge,
): string {
  if (age.kind === 'justNow') return t('sidebar.folderPeek.justNow');
  if (age.kind === 'weeks' && age.count === 1) return t('sidebar.folderPeek.weekAgo');
  if (age.kind === 'months' && age.count === 1) return t('sidebar.folderPeek.monthAgo');
  if (age.kind === 'years' && age.count === 1) return t('sidebar.folderPeek.yearAgo');
  const key = {
    minutes: 'sidebar.folderPeek.minutesAgo',
    hours: 'sidebar.folderPeek.hoursAgo',
    days: 'sidebar.folderPeek.daysAgo',
    weeks: 'sidebar.folderPeek.weeksAgo',
    months: 'sidebar.folderPeek.monthsAgo',
    years: 'sidebar.folderPeek.yearsAgo',
  }[age.kind] as MessageKey;
  return t(key, { count: age.count });
}

export function FolderPeek({
  folder,
  anchorTop,
  left,
  tabs,
  onOpenPin,
  onShowFolder,
  onClose,
  closing = false,
}: FolderPeekProps) {
  const t = useT();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [visitedAt, setVisitedAt] = useState<Record<string, number>>({});

  useEffect(() => {
    setQuery('');
    setActiveIndex(0);
    // Take focus for type-to-filter, unless the user is typing somewhere else in the sidebar.
    const focusTimer = window.setTimeout(() => {
      const active = document.activeElement;
      const typingElsewhere =
        active instanceof HTMLElement &&
        !active.closest('[data-folder-peek]') &&
        (active.isContentEditable || active.matches('input, textarea, select'));
      if (!typingElsewhere) searchRef.current?.focus({ preventScroll: true });
    }, 140);
    return () => window.clearTimeout(focusTimer);
  }, [folder.id]);

  const pinUrlsKey = useMemo(
    () =>
      folder.children
        .filter((child) => child.kind === 'pin')
        .map((pin) => `${pin.id}\0${pin.url}`)
        .join('\n'),
    [folder.children],
  );

  useEffect(() => {
    const pins = folder.children.filter((child) => child.kind === 'pin');
    if (pins.length === 0 || !chrome.history?.getVisits) {
      setVisitedAt({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      pins.map(async (pin) => {
        const visits = await chrome.history
          .getVisits({ url: pin.url })
          .catch(debugFallback('folder-peek: history.getVisits', [] as chrome.history.VisitItem[]));
        const last = visits.reduce((max, visit) => Math.max(max, visit.visitTime ?? 0), 0);
        return [pin.id, last] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setVisitedAt(Object.fromEntries(pairs.filter(([, time]) => time > 0)));
    });
    return () => {
      cancelled = true;
    };
  }, [pinUrlsKey]);

  const needle = query.trim().toLowerCase();
  const items = useMemo(
    () =>
      folder.children.filter((child) =>
        needle ? child.title.toLowerCase().includes(needle) : true,
      ),
    [folder.children, needle],
  );

  useEffect(() => {
    setActiveIndex((cur) => (items.length === 0 ? 0 : Math.min(cur, items.length - 1)));
  }, [items.length, needle]);

  const top = Math.min(Math.max(8, anchorTop - 10), Math.max(8, window.innerHeight - 160));
  const maxHeight = Math.max(160, window.innerHeight - top - 12);

  const activateItem = (node: PinnedNode, rowTop?: number) => {
    if (node.kind === 'folder') {
      onShowFolder(node, rowTop ?? top);
      return;
    }
    onOpenPin(node.id);
  };

  return createPortal(
    <div
      data-folder-peek=""
      className="fixed z-40"
      style={{ top, left, width: FOLDER_PEEK_WIDTH, maxHeight }}
    >
      <div
        role="dialog"
        aria-label={folder.title}
        onKeyDown={(event) => {
          if (isImeComposing(event)) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          } else if (event.key === 'ArrowDown' && items.length > 0) {
            event.preventDefault();
            setActiveIndex((cur) => (cur + 1) % items.length);
          } else if (event.key === 'ArrowUp' && items.length > 0) {
            event.preventDefault();
            setActiveIndex((cur) => (cur - 1 + items.length) % items.length);
          } else if (event.key === 'Enter' && items.length > 0) {
            const target = items[activeIndex];
            if (target) {
              event.preventDefault();
              activateItem(target);
            }
          }
        }}
        data-closing={closing ? 'true' : 'false'}
        className="arcline-folder-peek flex max-h-full flex-col overflow-hidden rounded-[14px]"
        style={{
          width: FOLDER_PEEK_WIDTH,
          maxHeight,
          border: '0.5px solid var(--rule)',
          boxShadow: '0 18px 48px rgb(0 0 0 / 0.28), var(--gloss)',
        }}
      >
        <label className="flex items-center gap-2 px-3 pt-2.5 pb-2">
          <Search size={14} strokeWidth={2} style={{ color: 'var(--ink-muted)' }} />
          <input
            ref={searchRef}
            key={folder.id}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('sidebar.folderPeek.search', { name: folder.title })}
            aria-label={t('sidebar.folderPeek.search', { name: folder.title })}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--ink-muted)]"
            style={{ color: 'var(--ink)' }}
          />
        </label>
        <div aria-hidden="true" className="mx-2 h-px" style={{ backgroundColor: 'var(--rule)' }} />
        <ul className="arcline-scroll m-0 flex list-none flex-col gap-0.5 overflow-y-auto p-1.5">
          {folder.children.length === 0 && (
            <li className="px-2 py-3 text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              {t('sidebar.folderPeek.empty')}
            </li>
          )}
          {folder.children.length > 0 && items.length === 0 && (
            <li className="px-2 py-3 text-[12.5px]" style={{ color: 'var(--ink-muted)' }}>
              {t('sidebar.search.noResults')}
            </li>
          )}
          {items.map((child, idx) => (
            <PeekRow
              key={child.id}
              node={child}
              tabs={tabs}
              visitedAt={visitedAt[child.id]}
              active={idx === activeIndex}
              onHover={() => setActiveIndex(idx)}
              ageText={(age) => ageLabel(t, age)}
              onActivate={activateItem}
            />
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

function PeekRow({
  node,
  tabs,
  visitedAt,
  active,
  onHover,
  ageText,
  onActivate,
}: {
  node: PinnedNode;
  tabs: Map<number, LiveTab>;
  visitedAt?: number;
  active: boolean;
  onHover: () => void;
  ageText: (age: PeekAge) => string;
  onActivate: (node: PinnedNode, rowTop?: number) => void;
}) {
  const live = node.kind === 'pin' && node.tabId !== undefined ? tabs.get(node.tabId) : undefined;
  const age = node.kind === 'pin' && visitedAt ? peekAge(Date.now(), visitedAt) : null;
  return (
    <li>
      <button
        type="button"
        data-active={active ? 'true' : undefined}
        onMouseEnter={onHover}
        onClick={(event) => onActivate(node, event.currentTarget.getBoundingClientRect().top)}
        className="flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left hover:bg-[var(--hover)] cursor-pointer"
        style={{ backgroundColor: active ? 'var(--hover)' : undefined }}
      >
        {node.kind === 'folder' ? (
          <Folder
            size={16}
            strokeWidth={1.7}
            className="shrink-0"
            style={{ color: 'var(--ink-muted)' }}
          />
        ) : (
          <Favicon
            url={live?.url || node.url}
            favIconUrl={live?.favIconUrl}
            title={node.title}
            size={16}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="arcline-title-fade block text-[13px] leading-tight">{node.title}</span>
          {age && (
            <span className="block text-[11px] leading-tight" style={{ color: 'var(--ink-muted)' }}>
              {ageText(age)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
