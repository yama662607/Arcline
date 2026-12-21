import {
  Check,
  ChevronDown,
  ExternalLink,
  Keyboard,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { SITE_SEARCHES } from '../../core/command-bar';
import { debugWarn } from '../../core/debug-log';
import type { MessageKey } from '../../core/i18n';
import { IS_MAC } from '../../core/platform';
import { sanitizeCustomSiteSearch } from '../../core/settings';
import {
  formatShortcutCombo,
  normalizeShortcutCombo,
  parseShortcutFromEvent,
} from '../../core/shortcut-keys';
import type {
  CustomCommandAction,
  CustomSiteSearch,
  Favorite,
  FavoriteShortcut,
  Settings,
} from '../../core/types';
import {
  BRAVE_EXT_SHORTCUTS_URL,
  detectBrave,
  guideUrl,
  newTabKeys,
  openBrowserPage,
  SHORTCUTS_URL,
  shortcutToKeys,
} from '../../onboarding/platform';
import { useT } from '../i18n';
import { Favicon } from './Favicon';
import { SwitcherKeysEditor } from './SwitcherKeysEditor';

const CUSTOM_ACTION_ROWS: ReadonlyArray<{
  action: CustomCommandAction;
  commandName: string;
  labelKey: MessageKey;
}> = [
  {
    action: 'openCommandBar',
    commandName: 'open-command-bar',
    labelKey: 'settings.shortcuts.openCommandBar',
  },
  {
    action: 'toggleSidebar',
    commandName: 'toggle-sidebar',
    labelKey: 'settings.shortcuts.toggleSidebar',
  },
  {
    action: 'nextSpace',
    commandName: 'next-space',
    labelKey: 'settings.shortcuts.nextSpace',
  },
  {
    action: 'previousSpace',
    commandName: 'previous-space',
    labelKey: 'settings.shortcuts.previousSpace',
  },
  {
    action: 'togglePin',
    commandName: 'toggle-pin',
    labelKey: 'settings.shortcuts.pin',
  },
];

/** Browser-level shortcuts shown with their live binding; the switcher has no page fallback. */
const BROWSER_ROWS: ReadonlyArray<{ id: string; commandName: string; labelKey: MessageKey }> = [
  ...CUSTOM_ACTION_ROWS.map((r) => ({
    id: r.action,
    commandName: r.commandName,
    labelKey: r.labelKey,
  })),
  {
    id: 'tabSwitcher',
    commandName: 'open-tab-switcher',
    labelKey: 'settings.shortcuts.tabSwitcher',
  },
];

/** Fixed controls that can't be rebound, so they never duplicate the list above. */
const OTHER_CONTROLS: ReadonlyArray<{ label: MessageKey; keys: (mac: boolean) => string[] }> = [
  { label: 'settings.shortcuts.swipe', keys: () => ['settings.shortcuts.swipeKey'] },
  { label: 'settings.shortcuts.search', keys: (mac) => (mac ? ['⌘', 'K'] : ['Ctrl', 'K']) },
  { label: 'settings.shortcuts.escape', keys: () => ['Esc'] },
];

function KeyCombo({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-1" role="img" aria-label={keys.join(' + ')}>
      {keys.map((k, i) => (
        <kbd
          key={`${k}-${i}`}
          className="rounded-md border px-1.5 py-0.5 font-mono text-[11px]"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

function openGuide(section: string) {
  const url = guideUrl(section);
  try {
    void chrome.tabs.create({ url });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

interface ShortcutSettingsPanelProps {
  settings: Settings;
  favorites: readonly Favorite[];
  onUpdateSettings: (next: Settings) => void;
}

export function ShortcutSettingsPanel({
  settings,
  favorites,
  onUpdateSettings,
}: ShortcutSettingsPanelProps) {
  const t = useT();
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordingAction, setRecordingAction] = useState<CustomCommandAction | null>(null);
  const [browserCommands, setBrowserCommands] = useState<Record<string, string>>({});
  const [isBrave, setIsBrave] = useState(false);
  const [prefix, setPrefix] = useState('');
  const [label, setLabel] = useState('');
  const [urlTemplate, setUrlTemplate] = useState('');
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void detectBrave().then((b) => {
      if (active) setIsBrave(b);
    });
    const loadCommands = () => {
      if (typeof chrome === 'undefined' || !chrome.commands?.getAll) return;
      void chrome.commands
        .getAll()
        .then((list) => {
          if (!active) return;
          const map: Record<string, string> = {};
          for (const cmd of list) {
            if (cmd.name) map[cmd.name] = cmd.shortcut ?? '';
          }
          setBrowserCommands(map);
        })
        .catch(debugWarn('shortcuts: commands.getAll'));
    };
    loadCommands();
    // Pick up changes made in the browser's shortcut page as soon as the user comes back.
    window.addEventListener('focus', loadCommands);
    return () => {
      active = false;
      window.removeEventListener('focus', loadCommands);
    };
  }, []);

  const updateCustomShortcut = (action: CustomCommandAction, combo: string) => {
    const normalized = normalizeShortcutCombo(combo);
    const next = { ...settings.customShortcuts };
    if (!normalized) {
      delete next[action];
    } else {
      next[action] = normalized;
    }
    onUpdateSettings({ ...settings, customShortcuts: next });
  };

  const handleRecordActionKeyDown = (
    action: CustomCommandAction,
    e: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setRecordingAction(null);
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      e.stopPropagation();
      updateCustomShortcut(action, '');
      setRecordingAction(null);
      return;
    }
    const combo = parseShortcutFromEvent(e);
    if (!combo) return;
    e.preventDefault();
    e.stopPropagation();
    updateCustomShortcut(action, combo);
    setRecordingAction(null);
  };

  const updateFavoriteMeta = (url: string, patch: Partial<FavoriteShortcut>) => {
    const current = settings.favoriteShortcuts[url] ?? {};
    const rawAlias = (patch.alias !== undefined ? patch.alias : (current.alias ?? ''))
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 24);
    const rawShortcut =
      patch.shortcut !== undefined
        ? normalizeShortcutCombo(patch.shortcut)
        : normalizeShortcutCombo(current.shortcut);

    const nextMap = { ...settings.favoriteShortcuts };
    if (!rawAlias && !rawShortcut) {
      delete nextMap[url];
    } else {
      nextMap[url] = {
        ...(rawAlias ? { alias: rawAlias } : {}),
        ...(rawShortcut ? { shortcut: rawShortcut } : {}),
      };
    }
    onUpdateSettings({ ...settings, favoriteShortcuts: nextMap });
  };

  const handleRecordKeyDown = (url: string, e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setRecordingUrl(null);
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      e.stopPropagation();
      updateFavoriteMeta(url, { shortcut: '' });
      setRecordingUrl(null);
      return;
    }
    const combo = parseShortcutFromEvent(e);
    if (!combo) return;
    e.preventDefault();
    e.stopPropagation();
    updateFavoriteMeta(url, { shortcut: combo });
    setRecordingUrl(null);
  };

  const handleAddSiteSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeCustomSiteSearch({
      id: editingSiteId ?? `custom:${prefix.trim().toLowerCase()}`,
      prefix,
      label,
      urlTemplate,
    });
    if (!cleaned) {
      setFormError(t('settings.siteSearch.invalid'));
      return;
    }
    setFormError(null);
    const rest = settings.customSiteSearches.filter(
      (item) =>
        item.id !== editingSiteId && item.prefix.toLowerCase() !== cleaned.prefix.toLowerCase(),
    );
    onUpdateSettings({
      ...settings,
      customSiteSearches: [...rest, cleaned],
    });
    setPrefix('');
    setLabel('');
    setUrlTemplate('');
    setEditingSiteId(null);
  };

  const handleStartEditSiteSearch = (item: CustomSiteSearch) => {
    setEditingSiteId(item.id);
    setPrefix(item.prefix);
    setLabel(item.label);
    setUrlTemplate(item.urlTemplate);
    setFormError(null);
  };

  const handleCancelEditSiteSearch = () => {
    setEditingSiteId(null);
    setPrefix('');
    setLabel('');
    setUrlTemplate('');
    setFormError(null);
  };

  const handleRemoveSiteSearch = (target: CustomSiteSearch) => {
    if (editingSiteId === target.id) handleCancelEditSiteSearch();
    onUpdateSettings({
      ...settings,
      customSiteSearches: settings.customSiteSearches.filter((s) => s.id !== target.id),
      disabledSiteSearchIds: settings.disabledSiteSearchIds.filter((id) => id !== target.id),
    });
  };

  const handleToggleSiteSearchEnabled = (siteId: string) => {
    const disabled = new Set(settings.disabledSiteSearchIds);
    if (disabled.has(siteId)) disabled.delete(siteId);
    else disabled.add(siteId);
    onUpdateSettings({
      ...settings,
      disabledSiteSearchIds: [...disabled],
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* 1. The shortcuts that work everywhere: the browser's own bindings, read live */}
      <section
        className="arcline-settings-card flex flex-col gap-2.5"
        data-testid="custom-shortcuts-section"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Keyboard size={13} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <div className="text-[12.5px] font-semibold">{t('settings.shortcuts.keysTitle')}</div>
          </div>
          <button
            type="button"
            data-testid="open-browser-shortcuts-btn"
            onClick={() => void openBrowserPage(isBrave ? BRAVE_EXT_SHORTCUTS_URL : SHORTCUTS_URL)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <ExternalLink size={11} aria-hidden="true" />
            <span>{t('settings.shortcuts.change')}</span>
          </button>
        </div>
        <p className="m-0 text-[11px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.shortcuts.keysHint')}
        </p>

        <div
          className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
        >
          {BROWSER_ROWS.map((row) => {
            const keys = shortcutToKeys(browserCommands[row.commandName] ?? '');
            // ⌘T always reaches the Command Bar through the New Tab page, even unassigned.
            const viaNewTab = row.commandName === 'open-command-bar' && keys.length === 0;
            const shown = viaNewTab ? newTabKeys(IS_MAC) : keys;
            return (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 px-2.5 py-2"
                data-testid={`browser-shortcut-${row.id}`}
              >
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-medium">{t(row.labelKey)}</div>
                  {viaNewTab && (
                    <button
                      type="button"
                      onClick={() => openGuide('flicker')}
                      className="cursor-pointer border-0 bg-transparent p-0 text-[10.5px] underline underline-offset-2"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {t('settings.shortcuts.viaNewTab')}
                    </button>
                  )}
                </div>
                {shown.length > 0 ? (
                  <KeyCombo keys={shown} />
                ) : (
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {t('settings.shortcuts.notSet')}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Advanced: extra keys the page-level overlay listens for (web pages only) */}
        <details className="group">
          <summary
            className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11.5px] font-medium [&::-webkit-details-marker]:hidden"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{t('settings.shortcuts.extraTitle')}</span>
            <ChevronDown
              size={13}
              className="transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="flex flex-col gap-1.5 pt-2">
            <p className="m-0 text-[11px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
              {t('settings.shortcuts.extraHint')}
            </p>
            {CUSTOM_ACTION_ROWS.map((row) => {
              const customCombo = settings.customShortcuts?.[row.action];
              const isRecording = recordingAction === row.action;
              return (
                <div
                  key={row.action}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <div className="min-w-0 flex-1 truncate text-[12px] font-medium">
                    {t(row.labelKey)}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`custom-shortcut-${row.action}`}
                      onClick={() => setRecordingAction(isRecording ? null : row.action)}
                      onBlur={() => {
                        if (isRecording) setRecordingAction(null);
                      }}
                      onKeyDown={(e) => {
                        if (isRecording) handleRecordActionKeyDown(row.action, e);
                      }}
                      className="h-7 min-w-[88px] cursor-pointer rounded-md border px-2 font-mono text-[11px] transition-colors outline-none"
                      style={{
                        borderColor: isRecording ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor: isRecording
                          ? 'color-mix(in oklch, var(--accent) 14%, var(--bg-surface))'
                          : 'var(--bg-surface)',
                        color:
                          isRecording || customCombo ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {isRecording
                        ? t('settings.favShortcuts.recording')
                        : customCombo
                          ? formatShortcutCombo(customCombo, IS_MAC)
                          : t('settings.favShortcuts.keyPlaceholder')}
                    </button>
                    {customCombo && !isRecording && (
                      <button
                        type="button"
                        onClick={() => updateCustomShortcut(row.action, '')}
                        aria-label={`Clear ${row.action}`}
                        className="flex size-6 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      </section>

      {/* The keys that move the Tab Switcher's selection while it is held open */}
      <section className="arcline-settings-card flex flex-col gap-2.5">
        <div className="text-[12.5px] font-semibold">{t('settings.switcherKeys.title')}</div>
        <SwitcherKeysEditor settings={settings} onUpdateSettings={onUpdateSettings} />
      </section>

      {/* 2. Controls that aren't shortcuts you can rebind (no duplicates of the list above) */}
      <section className="arcline-settings-card flex flex-col gap-2" data-testid="other-controls">
        <div className="text-[12.5px] font-semibold">{t('settings.shortcuts.otherTitle')}</div>
        <div
          className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
        >
          {OTHER_CONTROLS.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-3 px-2.5 py-2">
              <div className="min-w-0 text-[12px] font-medium">{t(item.label)}</div>
              <KeyCombo
                keys={item
                  .keys(IS_MAC)
                  .map((k) => (k.startsWith('settings.') ? t(k as MessageKey) : k))}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Favorite Aliases & Browser-wide Shortcuts */}
      <section className="arcline-settings-card flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5">
          <Star size={13} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <div className="text-[12.5px] font-semibold">{t('settings.favShortcuts.title')}</div>
        </div>
        <p className="m-0 text-[11px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.favShortcuts.hint')}
        </p>

        {favorites.length === 0 ? (
          <p className="m-0 py-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.favShortcuts.empty')}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {favorites.map((fav) => {
              const meta = settings.favoriteShortcuts[fav.url] ?? {};
              const isRecording = recordingUrl === fav.url;
              return (
                <div
                  key={fav.id}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <Favicon url={fav.url} title={fav.title} size={15} />
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                    {fav.title}
                  </span>
                  <input
                    type="text"
                    value={meta.alias ?? ''}
                    onChange={(e) => updateFavoriteMeta(fav.url, { alias: e.target.value })}
                    placeholder={t('settings.favShortcuts.aliasPlaceholder')}
                    aria-label={t('settings.favShortcuts.aliasAria', { title: fav.title })}
                    data-testid={`fav-alias-${fav.id}`}
                    className="h-7 w-[88px] rounded-md border px-2 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRecordingUrl(isRecording ? null : fav.url)}
                      onBlur={() => {
                        if (isRecording) setRecordingUrl(null);
                      }}
                      onKeyDown={(e) => {
                        if (isRecording) handleRecordKeyDown(fav.url, e);
                      }}
                      aria-label={t('settings.favShortcuts.keyAria', { title: fav.title })}
                      data-testid={`fav-shortcut-${fav.id}`}
                      className="h-7 min-w-[78px] cursor-pointer rounded-md border px-2 font-mono text-[11px] transition-colors outline-none"
                      style={{
                        borderColor: isRecording ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor: isRecording
                          ? 'color-mix(in oklch, var(--accent) 14%, var(--bg-surface))'
                          : 'var(--bg-surface)',
                        color:
                          isRecording || meta.shortcut
                            ? 'var(--text-primary)'
                            : 'var(--text-muted)',
                      }}
                    >
                      {isRecording
                        ? t('settings.favShortcuts.recording')
                        : meta.shortcut
                          ? formatShortcutCombo(meta.shortcut, IS_MAC)
                          : t('settings.favShortcuts.keyPlaceholder')}
                    </button>
                    {meta.shortcut && !isRecording && (
                      <button
                        type="button"
                        onClick={() => updateFavoriteMeta(fav.url, { shortcut: '' })}
                        aria-label={t('settings.favShortcuts.clearKeyAria', { title: fav.title })}
                        className="flex size-6 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Custom Site-Search Shortcuts */}
      <section className="arcline-settings-card flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5">
          <Search size={13} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <div className="text-[12.5px] font-semibold">{t('settings.siteSearch.title')}</div>
        </div>
        <p className="m-0 text-[11px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.siteSearch.hint')}
        </p>

        {settings.customSiteSearches.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {settings.customSiteSearches.map((item) => {
              const enabled = !settings.disabledSiteSearchIds.includes(item.id);
              return (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px]"
                  style={{
                    borderColor:
                      editingSiteId === item.id ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-canvas)',
                    opacity: enabled ? 1 : 0.55,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={() => handleToggleSiteSearchEnabled(item.id)}
                    aria-label={t('settings.siteSearch.toggleAria', { label: item.label })}
                    data-testid={`custom-site-toggle-${item.prefix}`}
                    className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
                  />
                  <code
                    className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'color-mix(in oklch, var(--accent) 16%, transparent)',
                      color: 'var(--accent)',
                    }}
                  >
                    {item.prefix}
                  </code>
                  <span className={`shrink-0 font-medium ${enabled ? '' : 'line-through'}`}>
                    {item.label}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[10.5px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.urlTemplate}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartEditSiteSearch(item)}
                    aria-label={t('settings.siteSearch.editAria', { label: item.label })}
                    data-testid={`custom-site-edit-${item.prefix}`}
                    className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveSiteSearch(item)}
                    aria-label={t('settings.siteSearch.removeAria', { label: item.label })}
                    className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <form onSubmit={handleAddSiteSearch} className="flex flex-col gap-2">
          <div className="grid grid-cols-[84px_1fr] gap-2">
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder={t('settings.siteSearch.prefixPlaceholder')}
              aria-label={t('settings.siteSearch.prefixPlaceholder')}
              data-testid="custom-site-prefix"
              className="h-8 rounded-lg border px-2 font-mono text-[11.5px] outline-none focus:border-[var(--accent)]"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('settings.siteSearch.labelPlaceholder')}
              aria-label={t('settings.siteSearch.labelPlaceholder')}
              data-testid="custom-site-label"
              className="h-8 rounded-lg border px-2.5 text-[11.5px] outline-none focus:border-[var(--accent)]"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={urlTemplate}
              onChange={(e) => setUrlTemplate(e.target.value)}
              placeholder="https://example.com/search?q=%s"
              aria-label={t('settings.siteSearch.urlPlaceholder')}
              data-testid="custom-site-url"
              className="h-8 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11.5px] outline-none focus:border-[var(--accent)]"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              data-testid="custom-site-add"
              className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {editingSiteId ? <Check size={13} /> : <Plus size={13} />}
              <span>
                {editingSiteId ? t('settings.siteSearch.save') : t('settings.siteSearch.add')}
              </span>
            </button>
            {editingSiteId && (
              <button
                type="button"
                onClick={handleCancelEditSiteSearch}
                className="flex h-8 shrink-0 cursor-pointer items-center rounded-lg border px-2.5 text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                {t('settings.siteSearch.cancel')}
              </button>
            )}
          </div>
          {formError && <p className="m-0 text-[11px] text-red-500">{formError}</p>}
        </form>

        {/* Built-in AI & Web Site Searches toggleable chips */}
        <div className="pt-1">
          <div className="mb-1.5 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {t('settings.siteSearch.builtInTitle')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SITE_SEARCHES.map((s) => {
              const enabled = !settings.disabledSiteSearchIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={enabled}
                  data-testid={`builtin-site-toggle-${s.id}`}
                  onClick={() => handleToggleSiteSearchEnabled(s.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-opacity"
                  style={{
                    borderColor: enabled ? 'var(--border-subtle)' : 'transparent',
                    backgroundColor: 'var(--bg-canvas)',
                    opacity: enabled ? 1 : 0.42,
                  }}
                >
                  <code className="font-mono font-semibold" style={{ color: s.accent }}>
                    {s.prefix}
                  </code>
                  <span
                    className={enabled ? '' : 'line-through'}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {s.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
