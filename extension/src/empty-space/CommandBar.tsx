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
import { debugFallback } from '../core/debug-log';
import { IS_MAC } from '../core/platform';
import { formatShortcutCombo } from '../core/shortcut-keys';
import type { ArchivedTab, CustomSiteSearch, Settings, SidebarState, Space } from '../core/types';
import { spaceHueOf } from '../shared/appearance';
import { Favicon } from '../sidepanel/components/Favicon';
import { useT } from '../sidepanel/i18n';
import './command-bar.css';
import { isImeComposing } from '../core/ime';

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

/** How long the list waits for history before showing the typed text without it. */
const HISTORY_WAIT_MS = 150;

async function searchHistory(text: string): Promise<CommandBarHistoryEntry[]> {
  if (typeof chrome === 'undefined' || !chrome.history?.search) return [];
  const entries = await chrome.history
    .search({ text, maxResults: text ? 36 : 16, startTime: Date.now() - HISTORY_WINDOW_MS })
    .catch(debugFallback('command-bar: history.search', [] as chrome.history.HistoryItem[]));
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
  /**
   * Modal iframe only. The overlay content script cannot see keys typed inside this frame, and this
   * frame cannot see keys typed on the host page. Host-page Escape is forwarded here so the same
   * priority (help, then query, then cancel) owns every Escape.
   */
  listenForHostEscape?: boolean;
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
  listenForHostEscape = false,
}: CommandBarProps) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [activeSiteSearchId, setActiveSiteSearchId] = useState<SiteSearchId | undefined>(undefined);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  /** The latest history answer, with the query it answers: the list is built from the pair. */
  const [historyFor, setHistoryFor] = useState<{
    query: string;
    entries: CommandBarHistoryEntry[];
  } | null>(null);
  const history = historyFor?.entries ?? null;
  /** The text whose history answer is overdue (see HISTORY_WAIT_MS); null while none is. */
  const [lateText, setLateText] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerHoverEnabledRef = useRef(false);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const listboxId = useId();
  const optionId = (idx: number) => `${listboxId}-opt-${idx}`;

  const resetPointerHover = useCallback(() => {
    pointerHoverEnabledRef.current = false;
    lastPointerPosRef.current = null;
  }, []);

  const queryRef = useRef(query);
  // Spaces typed around the same text change nothing about its history.
  useEffect(() => {
    queryRef.current = query;
    setHistoryFor((prev) =>
      prev && prev.query !== query && prev.query.trim() === query.trim()
        ? { ...prev, query }
        : prev,
    );
  }, [query]);

  // History is fetched at once for every new text, and only the answer for the latest text is
  // kept. It is keyed by the text, not the query, so a trailing space does not discard it.
  const historyText = query.trim();
  useEffect(() => {
    let active = true;
    // A slow answer must not freeze the list: after this, it shows the typed text without it.
    const late = window.setTimeout(() => {
      if (active) setLateText(historyText);
    }, HISTORY_WAIT_MS);
    void searchHistory(historyText).then((entries) => {
      if (!active) return;
      window.clearTimeout(late);
      setHistoryFor({ query: queryRef.current, entries });
    });
    return () => {
      active = false;
      window.clearTimeout(late);
    };
  }, [historyText]);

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

  // What the user typed, with whatever history there is: what Enter and Tab act on.
  const liveResult = useMemo(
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

  /**
   * What the list shows: the query that the history in hand answers, so the list changes once per
   * answer. Built from the typed text with the previous answer instead, the last top row would
   * drop below the new one for a frame and then vanish when the answer came: a flicker.
   */
  const shownQuery = historyFor && lateText !== query.trim() ? historyFor.query : query;
  const shownResult = useMemo(
    () =>
      buildCommandBarResults({
        query: shownQuery,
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
      shownQuery,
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
  const commandResult = shownResult;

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

  // The chip and the Tab suggestion follow the typed text at once, not the list.
  const activeChip = liveResult.activeSiteSearch;
  const suggestion = !activeChip ? liveResult.siteSearchSuggestion : undefined;

  const clearQuery = () => {
    setQuery('');
    setActiveSiteSearchId(undefined);
    setSelectedIdx(0);
  };

  // Help, then the query, then cancel. The input and a host-page forward share this function.
  const applyEscape = useCallback(() => {
    if (helpOpen) setHelpOpen(false);
    else if (query || activeChip) clearQuery();
    else onCancel();
  }, [helpOpen, query, activeChip, onCancel]);

  useEffect(() => {
    if (!listenForHostEscape) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const type = (event.data as { type?: string } | null)?.type;
      if (type === 'arcline:command-bar-escape') {
        applyEscape();
      } else if (type === 'arcline:command-bar-show') {
        inputRef.current?.focus({ preventScroll: true });
      } else if (type === 'arcline:command-bar-hide') {
        setHelpOpen(false);
        setQuery('');
        setActiveSiteSearchId(undefined);
        setSelectedIdx(0);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [listenForHostEscape, applyEscape]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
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
      applyEscape();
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
      // The list may still show the previous text for a moment; Enter acts on what was typed.
      const shownCurrent = shownQuery === query;
      const items = shownCurrent ? commandResult.items : liveResult.items;
      const chosen = (shownCurrent ? items[selectedIdx] : undefined) ?? items[0];
      if (chosen) void executeItem(chosen);
    }
  };

  if (!ready) return null;

  // Only the selected row adopts the Space color; everything else comes from command-bar.css tokens
  const spaceHue = spaceHueOf(space?.theme, space?.hue);
  const primaryHex = space?.theme?.nodes?.[0]?.hex;
  const accentVars = isNeutralHue(spaceHue)
    ? undefined
    : ({
        '--cmd-selected-bg': primaryHex
          ? `color-mix(in oklch, ${primaryHex} 62%, #141418)`
          : `hsl(${spaceHue} 58% 38%)`,
        '--cmd-selected-arrow': primaryHex
          ? `color-mix(in oklch, ${primaryHex} 58%, #101014)`
          : `hsl(${spaceHue} 58% 32%)`,
      } as React.CSSProperties);

  return (
    <section
      ref={cardRef}
      aria-label={t('commandBar.inputLabel')}
      className="arcline-cmd flex flex-col overflow-hidden rounded-[14px]"
      style={accentVars}
    >
      {/* Search Input Row */}
      <div className="arcline-cmd-header flex h-[58px] items-center gap-3 px-5">
        <Search size={18} className="arcline-cmd-muted shrink-0" />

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
          className="arcline-cmd-input h-full min-w-0 flex-1 border-0 bg-transparent text-[16.5px] outline-none"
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
            className="arcline-cmd-muted flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] font-medium transition-colors hover:bg-white/10"
          >
            <span>{t('commandBar.tabHintLabel', { site: suggestion.label })}</span>
            <kbd className="arcline-cmd-kbd rounded-[5px] border px-1.5 py-0.5 font-sans text-[11px] font-medium">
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
            className="arcline-cmd-muted grid size-6 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-white/10"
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
          className="arcline-cmd-muted arcline-cmd-toggle grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition-colors hover:bg-white/10"
        >
          <CircleHelp size={15} />
        </button>
      </div>

      {helpOpen && (
        <div
          data-testid="command-bar-help-panel"
          className="arcline-cmd-help flex flex-col gap-1.5 px-4 py-2.5 text-[11.5px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpNavigate')}</span>
            <span className="arcline-cmd-muted font-mono text-[11px]">↑ ↓ / ^P ^N</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpSiteSearch')}</span>
            <kbd className="arcline-cmd-kbd rounded border px-1.5 py-0.5 font-sans text-[10.5px]">
              Tab
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>
              {t('commandBar.helpWebSearch')} ({SEARCH_ENGINE_URLS[settings.searchEngine].label})
            </span>
            <span className="arcline-cmd-muted font-mono text-[11px]">
              {IS_MAC ? '⌘↵' : 'Ctrl+↵'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>{t('commandBar.helpClose')}</span>
            <span className="arcline-cmd-muted font-mono text-[11px]">Esc</span>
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
          <div role="status" className="arcline-cmd-muted py-8 text-center text-[13px]">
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
            // As in Arc, every open tab says "Switch to Tab", selected or not: what Enter does
            // there is the same on every such row.
            const rightLabel =
              item.kind === 'tab'
                ? badgeText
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
                className="arcline-cmd-row flex min-h-[48px] w-full cursor-pointer items-center gap-3.5 rounded-[10px] px-3.5 py-2.5 text-left transition-colors"
              >
                {renderItemGlyph(item, settings.customSiteSearches)}
                <div className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
                  <span className="truncate text-[14px] font-medium">{displayItemTitle(item)}</span>
                  {showInlineHost && (
                    <span className="arcline-cmd-host shrink-0 truncate text-[13px]">— {host}</span>
                  )}
                </div>
                {item.kind === 'favorite' && item.alias && (
                  <span className="arcline-cmd-alias shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px]">
                    @{item.alias}
                  </span>
                )}
                {item.kind === 'favorite' && item.shortcut && (
                  <kbd className="arcline-cmd-shortcut shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[11px]">
                    {formatShortcutCombo(item.shortcut, IS_MAC)}
                  </kbd>
                )}
                {rightLabel && (
                  <span className="arcline-cmd-label shrink-0 text-[12.5px] font-medium">
                    {rightLabel}
                  </span>
                )}
                {showRightAction && (
                  <span
                    aria-hidden="true"
                    className="arcline-cmd-arrow grid size-5 shrink-0 place-items-center rounded-[6px]"
                  >
                    <ArrowRight size={12} strokeWidth={selected ? 2.5 : 2} />
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
