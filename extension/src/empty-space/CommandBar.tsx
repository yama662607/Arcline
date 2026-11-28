import {
  Archive,
  ArrowRight,
  Bookmark,
  CircleHelp,
  Clock,
  Globe,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { type RefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { isNeutralHue } from '../core/colors';
import {
  buildCommandBarResults,
  buildSearchUrl,
  buildSiteSearchUrl,
  type CommandBarBadge,
  type CommandBarHistoryEntry,
  type CommandBarItem,
  type CommandBarTab,
  getSiteSearchById,
  matchSiteSearchPrefix,
  SEARCH_ENGINE_URLS,
  type SiteSearchId,
} from '../core/command-bar';
import { IS_MAC } from '../core/platform';
import { formatShortcutCombo } from '../core/shortcut-keys';
import type { ArchivedTab, CustomSiteSearch, Settings, SidebarState, Space } from '../core/types';
import { spaceHueOf } from '../shared/appearance';
import { Favicon } from '../sidepanel/components/Favicon';
import { useT } from '../sidepanel/i18n';

const BADGE_KEY: Record<CommandBarBadge, `commandBar.badge.${CommandBarBadge}`> = {
  switchTab: 'commandBar.badge.switchTab',
  favorite: 'commandBar.badge.favorite',
  pinned: 'commandBar.badge.pinned',
  history: 'commandBar.badge.history',
  archived: 'commandBar.badge.archived',
  action: 'commandBar.badge.action',
  siteSearch: 'commandBar.badge.siteSearch',
  search: 'commandBar.badge.search',
  navigate: 'commandBar.badge.navigate',
};

const HISTORY_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

function renderItemGlyph(item: CommandBarItem, customSiteSearches: readonly CustomSiteSearch[]) {
  if (item.kind === 'siteSearch') {
    const site = getSiteSearchById(item.siteSearchId, customSiteSearches);
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-[6px] text-[10px] font-bold text-white"
        style={{ backgroundColor: site.accent }}
      >
        {site.prefix.toUpperCase()}
      </span>
    );
  }
  if (item.kind === 'quickAction') {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-[6px]"
        style={{ backgroundColor: 'var(--hover)', color: 'var(--accent)' }}
      >
        <Sparkles size={12} />
      </span>
    );
  }
  if (item.kind === 'webSearch') {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-[6px]"
        style={{ backgroundColor: 'var(--hover)', color: 'var(--ink-muted)' }}
      >
        <Search size={12} />
      </span>
    );
  }
  if (item.kind === 'navigate') {
    return (
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center rounded-[6px]"
        style={{ backgroundColor: 'var(--hover)', color: 'var(--accent)' }}
      >
        <Globe size={12} />
      </span>
    );
  }
  if (item.url) {
    return <Favicon url={item.url} favIconUrl={item.favIconUrl} title={item.title} size={18} />;
  }
  if (item.kind === 'favorite') return <Star size={14} />;
  if (item.kind === 'pin') return <Bookmark size={14} />;
  if (item.kind === 'archived') return <Archive size={14} />;
  return <Clock size={14} />;
}

function shortHost(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function toHistoryEntries(items: chrome.history.HistoryItem[]): CommandBarHistoryEntry[] {
  const out: CommandBarHistoryEntry[] = [];
  for (const e of items) {
    if (!e.url) continue;
    out.push({
      url: e.url,
      title: e.title,
      lastVisitTime: e.lastVisitTime,
      visitCount: e.visitCount,
    });
  }
  return out;
}

async function searchHistory(text: string): Promise<CommandBarHistoryEntry[]> {
  if (typeof chrome === 'undefined' || !chrome.history?.search) return [];
  const entries = await chrome.history
    .search({ text, maxResults: text ? 36 : 16, startTime: Date.now() - HISTORY_WINDOW_MS })
    .catch(() => [] as chrome.history.HistoryItem[]);
  return toHistoryEntries(entries);
}

export interface CommandBarProps {
  windowId: number | null;
  state: SidebarState;
  space: Space | undefined;
  settings: Settings;
  openTabs: readonly CommandBarTab[];
  archived: readonly ArchivedTab[];
  cardRef: RefObject<HTMLElement | null>;
  /** Esc / cancel: leave without doing anything. */
  onCancel: () => void;
  /** Runs a non-navigation item (Space/tab/theme/etc. commands); then the bar should go away. */
  onExecute: (item: CommandBarItem) => Promise<void>;
  /** Open a typed URL or search. */
  onNavigate: (url: string) => Promise<void>;
  /** Called once the first complete frame (tabs, favorites, history) has been painted. */
  onReady?: () => void;
}

/**
 * Arc-style Command Bar card: search input, site-search chips, help, and fused live results.
 * Mode-agnostic; how it opens and closes is decided by the host (StartPage / modal entry).
 */
export function CommandBar({
  windowId,
  state,
  space,
  settings,
  openTabs,
  archived,
  cardRef,
  onCancel,
  onExecute,
  onNavigate,
  onReady,
}: CommandBarProps) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [activeSiteSearchId, setActiveSiteSearchId] = useState<SiteSearchId | undefined>(undefined);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const [history, setHistory] = useState<CommandBarHistoryEntry[] | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerHoverEnabledRef = useRef(false);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastHistoryTextRef = useRef<string | null>(null);
  const listboxId = useId();
  const optionId = (idx: number) => `${listboxId}-opt-${idx}`;

  const resetPointerHover = useCallback(() => {
    pointerHoverEnabledRef.current = false;
    lastPointerPosRef.current = null;
  }, []);

  // Initial (empty-query) history is part of the first paint, so it is fetched immediately; later
  // queries are debounced. The same text is never fetched twice in a row.
  useEffect(() => {
    const text = query.trim();
    if (lastHistoryTextRef.current === text) return;
    let active = true;
    const run = () => {
      lastHistoryTextRef.current = text;
      void searchHistory(text).then((entries) => {
        if (active) setHistory(entries);
      });
    };
    if (lastHistoryTextRef.current === null) {
      run();
      return () => {
        active = false;
      };
    }
    const timer = window.setTimeout(run, 45);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const ready = history !== null;

  useEffect(() => {
    if (!ready) return;
    const rafId = requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      onReady?.();
    });
    return () => cancelAnimationFrame(rafId);
  }, [ready, onReady]);

  // Keep keyboard focus in the search box when the tab/window regains focus
  useEffect(() => {
    if (!ready) return;
    const focusInput = () => inputRef.current?.focus({ preventScroll: true });
    const onVisibility = () => {
      if (!document.hidden) focusInput();
    };
    window.addEventListener('focus', focusInput);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', focusInput);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready]);

  // Auto-detect prefix + space (e.g. "gh " or "yt ") and promote to a colored chip immediately
  useEffect(() => {
    if (activeSiteSearchId) return;
    const match = matchSiteSearchPrefix(
      query,
      settings.customSiteSearches,
      settings.disabledSiteSearchIds,
    );
    if (match) {
      setActiveSiteSearchId(match.siteSearch.id);
      setQuery(match.term);
      setSelectedIdx(0);
    }
  }, [query, activeSiteSearchId, settings.customSiteSearches, settings.disabledSiteSearchIds]);

  const actionLabels = useMemo(
    () => ({
      newSpace: t('commandBar.action.newSpace'),
      toggleTheme: t('commandBar.action.toggleTheme'),
      openSettings: t('commandBar.action.openSettings'),
      clearTodayTabs: t('commandBar.action.clearTodayTabs'),
      openOnboarding: t('commandBar.action.openOnboarding'),
      openShortcuts: t('commandBar.action.openShortcuts'),
    }),
    [t],
  );

  const activeTabId = useMemo(
    () =>
      windowId !== null
        ? openTabs.find((tab) => tab.windowId === windowId && tab.active)?.id
        : undefined,
    [openTabs, windowId],
  );

  const commandResult = useMemo(
    () =>
      buildCommandBarResults({
        query,
        openTabs: [...openTabs],
        favorites: state.favorites,
        spaces: state.spaces,
        history: history ?? [],
        archived: [...archived],
        searchEngine: settings.searchEngine,
        activeSpaceId: space?.id,
        activeSiteSearchId,
        activeTabId,
        actionLabels,
        customSiteSearches: settings.customSiteSearches,
        disabledSiteSearchIds: settings.disabledSiteSearchIds,
        favoriteShortcuts: settings.favoriteShortcuts,
      }),
    [
      query,
      openTabs,
      state.favorites,
      state.spaces,
      history,
      archived,
      settings.searchEngine,
      settings.customSiteSearches,
      settings.disabledSiteSearchIds,
      settings.favoriteShortcuts,
      space?.id,
      activeSiteSearchId,
      activeTabId,
      actionLabels,
    ],
  );

  useEffect(() => {
    if (selectedIdx >= commandResult.items.length) {
      setSelectedIdx(Math.max(0, commandResult.items.length - 1));
    }
  }, [commandResult.items.length, selectedIdx]);

  useEffect(() => {
    rowRefs.current[selectedIdx]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  const executeItem = useCallback(
    async (item: CommandBarItem) => {
      if (item.action.type === 'openUrl') {
        await onNavigate(item.action.url);
        return;
      }
      await onExecute(item);
    },
    [onExecute, onNavigate],
  );

  const displayItemTitle = (item: CommandBarItem): string => {
    if (item.kind === 'webSearch') {
      return t('commandBar.searchWith', {
        engine: SEARCH_ENGINE_URLS[item.engine].label,
        term: item.term,
      });
    }
    if (item.kind === 'siteSearch') {
      const site = getSiteSearchById(item.siteSearchId, settings.customSiteSearches);
      return t('commandBar.searchSite', { site: site.label, term: item.term });
    }
    if (item.kind === 'navigate') {
      return t('commandBar.openUrl', { url: item.subtitle || item.title });
    }
    return item.title;
  };

  const activeChip = commandResult.activeSiteSearch;
  const suggestion = !activeChip ? commandResult.siteSearchSuggestion : undefined;

  const clearQuery = () => {
    setQuery('');
    setActiveSiteSearchId(undefined);
    setSelectedIdx(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isCtrlOnly = e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === 'ArrowDown' || (isCtrlOnly && (e.key === 'n' || e.key === 'N'))) {
      e.preventDefault();
      resetPointerHover();
      if (commandResult.items.length > 0) {
        setSelectedIdx((i) => (i + 1) % commandResult.items.length);
      }
      return;
    }
    if (e.key === 'ArrowUp' || (isCtrlOnly && (e.key === 'p' || e.key === 'P'))) {
      e.preventDefault();
      resetPointerHover();
      if (commandResult.items.length > 0) {
        setSelectedIdx((i) => (i - 1 + commandResult.items.length) % commandResult.items.length);
      }
      return;
    }
    if (e.key === 'Tab' && suggestion) {
      e.preventDefault();
      resetPointerHover();
      setActiveSiteSearchId(suggestion.id);
      setQuery('');
      setSelectedIdx(0);
      return;
    }
    if (e.key === 'Backspace' && !query && activeChip) {
      e.preventDefault();
      setActiveSiteSearchId(undefined);
      return;
    }
    if (e.key === 'Escape') {
      // Priorities 1-2 of the start page Escape table (see use-dismiss.ts); then cancel.
      e.preventDefault();
      if (helpOpen) setHelpOpen(false);
      else if (query || activeChip) clearQuery();
      else onCancel();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if ((e.metaKey || e.ctrlKey) && trimmed) {
        const directUrl = activeChip
          ? buildSiteSearchUrl(activeChip, trimmed)
          : buildSearchUrl(settings.searchEngine, trimmed);
        void onNavigate(directUrl);
        return;
      }
      const chosen = commandResult.items[selectedIdx] ?? commandResult.items[0];
      if (chosen) void executeItem(chosen);
    }
  };

  if (!ready) return null;

  const spaceHue = spaceHueOf(space?.theme, space?.hue);
  const primaryHex = space?.theme?.nodes?.[0]?.hex;
  const hasAccentHue = !isNeutralHue(spaceHue);
  // Authentic Arc Command Bar surface: deep matte obsidian charcoal with macOS floating-panel
  // 3D rim lighting; ONLY the active row highlight (and selected arrow) adopts the Space theme color.
  const cardBg = 'rgba(24, 25, 28, 0.96)';
  const cardBgGradient =
    'linear-gradient(180deg, rgba(31, 32, 36, 0.96) 0%, rgba(21, 22, 25, 0.97) 100%)';
  const selectedRowBg = hasAccentHue
    ? primaryHex
      ? `color-mix(in oklch, ${primaryHex} 62%, #141418)`
      : `hsl(${spaceHue} 58% 38%)`
    : 'rgba(255, 255, 255, 0.14)';
  const selectedArrowColor = hasAccentHue
    ? primaryHex
      ? `color-mix(in oklch, ${primaryHex} 58%, #101014)`
      : `hsl(${spaceHue} 58% 32%)`
    : '#1c1c1f';
  const cardInk = 'rgba(255, 255, 255, 0.86)';
  const cardMuted = 'rgba(255, 255, 255, 0.44)';
  const cardRule = 'rgba(255, 255, 255, 0.08)';

  return (
    <section
      ref={cardRef}
      aria-label={t('commandBar.inputLabel')}
      className="flex flex-col overflow-hidden rounded-[14px]"
      style={{
        colorScheme: 'dark',
        backgroundColor: cardBg,
        backgroundImage: cardBgGradient,
        WebkitBackdropFilter: 'blur(32px) saturate(1.2)',
        backdropFilter: 'blur(32px) saturate(1.2)',
        border: '0.5px solid rgba(255, 255, 255, 0.18)',
        boxShadow:
          '0 32px 84px rgb(0 0 0 / 0.62), 0 12px 28px rgb(0 0 0 / 0.36), 0 0 0 1px rgb(0 0 0 / 0.55), inset 0 1px 0 rgb(255 255 255 / 0.16), inset 0 0 0 0.5px rgb(255 255 255 / 0.06)',
        color: cardInk,
      }}
    >
      {/* Search Input Row */}
      <div
        className="flex h-[58px] items-center gap-3 px-5"
        style={{ borderBottom: `1px solid ${cardRule}` }}
      >
        <Search size={18} className="shrink-0" style={{ color: cardMuted }} />

        {activeChip && (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-semibold text-white"
            style={{ backgroundColor: activeChip.accent }}
          >
            <span>{activeChip.label}</span>
            <button
              type="button"
              aria-label={t('commandBar.removeChip', { site: activeChip.label })}
              onClick={() => {
                setActiveSiteSearchId(undefined);
                inputRef.current?.focus();
              }}
              className="grid size-3.5 cursor-pointer place-items-center rounded-full hover:bg-black/20"
            >
              <X size={10} />
            </button>
          </span>
        )}

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            resetPointerHover();
            setQuery(e.target.value);
            setSelectedIdx(0);
          }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={commandResult.items.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={
            commandResult.items[selectedIdx] ? optionId(selectedIdx) : undefined
          }
          placeholder={
            activeChip
              ? t('commandBar.sitePlaceholder', { site: activeChip.label })
              : t('commandBar.placeholder')
          }
          aria-label={t('commandBar.inputLabel')}
          className="h-full min-w-0 flex-1 border-0 bg-transparent text-[16.5px] outline-none placeholder:text-white/40"
          style={{ color: '#f5f5f7' }}
        />

        {suggestion && (
          <button
            type="button"
            data-testid="command-bar-tab-hint"
            onClick={() => {
              setActiveSiteSearchId(suggestion.id);
              setQuery('');
              inputRef.current?.focus();
            }}
            className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] font-medium transition-colors hover:bg-white/10"
            style={{ color: cardMuted }}
          >
            <span>{t('commandBar.tabHintLabel', { site: suggestion.label })}</span>
            <kbd
              className="rounded-[5px] border px-1.5 py-0.5 font-sans text-[11px] font-medium"
              style={{
                borderColor: 'rgba(255, 255, 255, 0.16)',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: 'rgba(255, 255, 255, 0.78)',
              }}
            >
              Tab
            </kbd>
          </button>
        )}

        {(query || activeChip) && !suggestion && (
          <button
            type="button"
            aria-label={t('commandBar.clear')}
            onClick={() => {
              clearQuery();
              inputRef.current?.focus();
            }}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-white/10"
            style={{ color: cardMuted }}
          >
            <X size={14} />
          </button>
        )}

        <button
          type="button"
          data-testid="command-bar-help-btn"
          aria-label={t('commandBar.helpTitle')}
          aria-expanded={helpOpen}
          title={t('commandBar.helpTitle')}
          onClick={() => setHelpOpen((prev) => !prev)}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition-colors hover:bg-white/10"
          style={{
            color: helpOpen ? 'rgba(255, 255, 255, 0.92)' : cardMuted,
            backgroundColor: helpOpen ? 'rgba(255, 255, 255, 0.12)' : 'transparent',
          }}
        >
          <CircleHelp size={15} />
        </button>
      </div>

      {helpOpen && (
        <div
          data-testid="command-bar-help-panel"
          className="flex flex-col gap-1.5 px-4 py-2.5 text-[11.5px]"
          style={{
            borderBottom: `1px solid ${cardRule}`,
            backgroundColor: 'rgba(255, 255, 255, 0.04)',
            color: 'rgba(255, 255, 255, 0.78)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpNavigate')}</span>
            <span className="font-mono text-[11px]" style={{ color: cardMuted }}>
              ↑ ↓ / ^P ^N
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpSiteSearch')}</span>
            <kbd
              className="rounded border px-1.5 py-0.5 font-sans text-[10.5px]"
              style={{
                borderColor: 'rgba(255, 255, 255, 0.16)',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
              }}
            >
              Tab
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>
              {t('commandBar.helpWebSearch')} ({SEARCH_ENGINE_URLS[settings.searchEngine].label})
            </span>
            <span className="font-mono text-[11px]" style={{ color: cardMuted }}>
              {IS_MAC ? '⌘↵' : 'Ctrl+↵'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpClose')}</span>
            <span className="font-mono text-[11px]" style={{ color: cardMuted }}>
              Esc
            </span>
          </div>
        </div>
      )}

      {/* Fused Live Results */}
      <div
        id={listboxId}
        role="listbox"
        aria-label={t('commandBar.inputLabel')}
        className="arcline-scroll flex max-h-[280px] flex-col gap-1 px-2.5 py-2"
        onPointerMove={(e) => {
          const prev = lastPointerPosRef.current;
          if (!prev) {
            lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
            return;
          }
          if (Math.abs(e.clientX - prev.x) >= 2 || Math.abs(e.clientY - prev.y) >= 2) {
            lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
            pointerHoverEnabledRef.current = true;
          }
        }}
      >
        {commandResult.items.length === 0 ? (
          <div role="status" className="py-8 text-center text-[13px]" style={{ color: cardMuted }}>
            {t('commandBar.noResults')}
          </div>
        ) : (
          commandResult.items.map((item, idx) => {
            const selected = idx === selectedIdx;
            const badgeText = t(BADGE_KEY[item.badge]);
            const host = shortHost(item.url);
            const showInlineHost =
              host !== null &&
              item.kind !== 'tab' &&
              item.kind !== 'webSearch' &&
              item.kind !== 'siteSearch' &&
              item.kind !== 'navigate' &&
              !item.title.toLowerCase().includes(host.toLowerCase());
            const showRightAction =
              item.kind === 'tab' || item.kind === 'pin' || item.kind === 'archived';
            const rightLabel =
              item.kind === 'tab'
                ? selected
                  ? badgeText
                  : item.spaceName || badgeText
                : showRightAction
                  ? item.spaceName || badgeText
                  : null;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                type="button"
                id={optionId(idx)}
                role="option"
                aria-selected={selected}
                // Focus stays in the input (aria-activedescendant); Tab must not walk the rows
                tabIndex={-1}
                data-command-item-kind={item.kind}
                data-selected={selected ? 'true' : 'false'}
                onPointerMove={() => {
                  if (pointerHoverEnabledRef.current && selectedIdx !== idx) {
                    setSelectedIdx(idx);
                  }
                }}
                onClick={() => void executeItem(item)}
                className="flex min-h-[48px] w-full cursor-pointer items-center gap-3.5 rounded-[10px] px-3.5 py-2.5 text-left transition-colors"
                style={{
                  backgroundColor: selected ? selectedRowBg : 'transparent',
                  color: selected ? '#ffffff' : cardInk,
                  boxShadow: selected
                    ? 'inset 0 0.5px 0 rgb(255 255 255 / 0.16), 0 1px 3px rgb(0 0 0 / 0.24)'
                    : 'none',
                }}
              >
                {renderItemGlyph(item, settings.customSiteSearches)}
                <div className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
                  <span className="truncate text-[14px] font-medium">{displayItemTitle(item)}</span>
                  {showInlineHost && (
                    <span
                      className="shrink-0 truncate text-[13px]"
                      style={{ color: selected ? 'rgba(255, 255, 255, 0.72)' : cardMuted }}
                    >
                      — {host}
                    </span>
                  )}
                </div>
                {item.kind === 'favorite' && item.alias && (
                  <span
                    className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px]"
                    style={{
                      backgroundColor: selected
                        ? 'rgba(255, 255, 255, 0.2)'
                        : 'rgba(255, 255, 255, 0.08)',
                      color: selected ? '#ffffff' : 'rgba(255, 255, 255, 0.78)',
                    }}
                  >
                    @{item.alias}
                  </span>
                )}
                {item.kind === 'favorite' && item.shortcut && (
                  <kbd
                    className="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px]"
                    style={{
                      borderColor: selected ? 'rgba(255, 255, 255, 0.35)' : cardRule,
                      color: selected ? '#ffffff' : cardMuted,
                    }}
                  >
                    {formatShortcutCombo(item.shortcut, IS_MAC)}
                  </kbd>
                )}
                {rightLabel && (
                  <span
                    className="shrink-0 text-[12.5px] font-medium"
                    style={{ color: selected ? 'rgba(255, 255, 255, 0.94)' : cardMuted }}
                  >
                    {rightLabel}
                  </span>
                )}
                {showRightAction &&
                  (selected ? (
                    <span
                      aria-hidden="true"
                      className="grid size-5 shrink-0 place-items-center rounded-[6px] bg-white"
                      style={{ color: selectedArrowColor }}
                    >
                      <ArrowRight size={12} strokeWidth={2.5} />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="grid size-5 shrink-0 place-items-center"
                      style={{ color: cardMuted }}
                    >
                      <ArrowRight size={12} strokeWidth={2} />
                    </span>
                  ))}
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
