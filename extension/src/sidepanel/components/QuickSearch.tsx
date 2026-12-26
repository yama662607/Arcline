import { Check, Link2, Search, X } from 'lucide-react';
import { useState } from 'react';
import { debugWarn } from '../../shared/debug-log';
import { isImeComposing } from '../../core/ime';
import type { LiveTab } from '../../core/types';
import { webHost } from '../../core/url-host';
import { Favicon } from '../../shared/Favicon';
import { useT } from '../../shared/i18n';
import type { QuickSearchHit, useQuickSearch } from '../hooks/use-quick-search';

interface SearchProps {
  search: ReturnType<typeof useQuickSearch>;
  openSearchHit: (hit: QuickSearchHit) => void;
}

export function QuickSearchBar({
  search,
  openSearchHit,
  activeTab,
  showToast,
  showTopBar,
}: SearchProps & {
  activeTab?: LiveTab;
  showToast: (message: string) => void;
  showTopBar: boolean;
}) {
  const t = useT();
  const {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    searchInputRef,
    selectedHitIdx,
    setSelectedHitIdx,
    searchResults,
  } = search;
  const [copiedUrl, setCopiedUrl] = useState(false);
  const activeHostLabel = webHost(activeTab?.url) ?? '';
  return showTopBar || searchOpen || query ? (
    <header className="flex shrink-0 items-center px-3 pt-2.5 pb-1.5">
      <div
        className="flex h-[34px] flex-1 items-center gap-1.5 rounded-[10px] px-2.5 transition-[background-color,box-shadow] duration-150"
        style={{
          backgroundColor: searchOpen ? 'var(--pill)' : 'var(--urlbar)',
          boxShadow: 'var(--pill-shadow)',
        }}
      >
        <Search
          size={13}
          className="shrink-0"
          style={{ color: 'var(--ink-muted)', opacity: searchOpen ? 0.9 : 0.7 }}
        />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onFocus={() => setSearchOpen(true)}
          onBlur={() => {
            if (!query) setSearchOpen(false);
          }}
          onChange={(e) => {
            setSearchOpen(true);
            setQuery(e.target.value);
            setSelectedHitIdx(0);
          }}
          onKeyDown={(e) => {
            if (!searchResults.length || isImeComposing(e)) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedHitIdx((i) => (i + 1) % searchResults.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedHitIdx((i) => (i - 1 + searchResults.length) % searchResults.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const hit = searchResults[selectedHitIdx];
              if (hit) openSearchHit(hit);
            }
          }}
          placeholder={activeHostLabel || t('sidebar.search.placeholder')}
          aria-label={t('sidebar.search.label')}
          className="w-full border-0 bg-transparent text-[13px] outline-none placeholder:text-[var(--ink-muted)]"
        />
        {query ? (
          <button
            type="button"
            aria-label={t('sidebar.search.clear')}
            onClick={() => {
              setQuery('');
              setSearchOpen(false);
            }}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md hover:bg-[var(--hover)] cursor-pointer"
            style={{ color: 'var(--ink-muted)' }}
          >
            <X size={12} />
          </button>
        ) : (
          activeTab?.url &&
          /^https?:\/\//i.test(activeTab.url) && (
            <button
              type="button"
              title={t('sidebar.search.copyCurrentUrl')}
              aria-label={t('sidebar.search.copyCurrentUrl')}
              onClick={() => {
                void navigator.clipboard
                  .writeText(activeTab.url)
                  .then(() => {
                    setCopiedUrl(true);
                    showToast(t('common.toast.urlCopied'));
                    setTimeout(() => setCopiedUrl(false), 1400);
                  })
                  .catch(debugWarn('sidebar: clipboard.writeText'));
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-all hover:bg-[var(--hover)] active:scale-90 cursor-pointer"
              style={{ color: copiedUrl ? 'var(--accent)' : 'var(--ink-muted)' }}
            >
              {copiedUrl ? <Check size={13} /> : <Link2 size={13} />}
            </button>
          )
        )}
      </div>
    </header>
  ) : (
    <div aria-hidden="true" className="h-2 shrink-0" />
  );
}
export function QuickSearchResults({ search, openSearchHit }: SearchProps) {
  const t = useT();
  const { searchResults, selectedHitIdx, setSelectedHitIdx } = search;
  return (
    <section aria-label={t('sidebar.search.results')} className="px-2 py-1">
      {searchResults.length === 0 ? (
        <p className="py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {t('sidebar.search.noResults')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {searchResults.map((hit, idx) => (
            <li key={hit.key}>
              <button
                type="button"
                onClick={() => openSearchHit(hit)}
                onMouseEnter={() => setSelectedHitIdx(idx)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: idx === selectedHitIdx ? 'var(--bg-hover)' : undefined,
                }}
              >
                <Favicon url={hit.url} favIconUrl={hit.favIconUrl} title={hit.title} size={15} />
                <span className="min-w-0 flex-1 truncate text-[12.5px]">{hit.title}</span>
                {hit.spaceName && (
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {hit.spaceName}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
