import type {
  LanguagePreference,
  AutoArchiveHours,
  CommandBarOpenMode,
  ThemeMode,
  Settings,
  SidebarState,
  SearchEngine,
} from '../../core/types';
import { SettingToggle } from './SettingToggle';
import { Monitor, Moon, Sun } from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../../core/languages';
import { SHORTCUTS_URL } from '../../shared/host-browser';
import { useT } from '../../shared/i18n';
import { WallpaperSettingsCard } from '../../shared/WallpaperSettingsCard';

const SEARCH_ENGINE_OPTIONS: ReadonlyArray<{ value: SearchEngine; label: string }> = [
  { value: 'google', label: 'Google' },
  { value: 'duckduckgo', label: 'DuckDuckGo' },
  { value: 'brave', label: 'Brave Search' },
];

export function GeneralSettings({
  settings,
  sidebarState,
  onUpdateSettings,
  close,
}: {
  settings: Settings;
  sidebarState: SidebarState;
  onUpdateSettings: (next: Settings) => void;
  close: () => void;
}) {
  const t = useT();
  const selectLanguage = (next: LanguagePreference) => {
    if (next === settings.language) return;
    onUpdateSettings({ ...settings, language: next });
  };

  const openGuide = (page: 'guide.html' | 'onboarding.html') => {
    const url = chrome.runtime.getURL(page);
    try {
      void chrome.tabs.create({ url });
    } catch {
      window.open(url, '_blank', 'noopener');
    }
    close();
  };

  return (
    <>
      <div className="arcline-settings-card flex flex-col gap-2">
        <div>
          <div className="font-medium">{t('settings.language.label')}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.language.description')}
          </div>
        </div>
        <fieldset
          aria-label={t('settings.language.ariaLabel')}
          data-testid="language-selector"
          className="m-0 grid grid-cols-3 gap-1.5 border-0 p-0"
        >
          {LANGUAGE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              data-testid={`language-option-${option.value}`}
              aria-pressed={settings.language === option.value}
              onClick={() => selectLanguage(option.value)}
              className="flex items-center justify-center rounded-lg border py-2 text-[12px] font-medium transition-all cursor-pointer"
              style={{
                borderColor:
                  settings.language === option.value ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor:
                  settings.language === option.value ? 'var(--bg-active)' : 'var(--bg-canvas)',
              }}
            >
              {option.value === 'auto' ? t('settings.language.auto') : option.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="arcline-settings-card flex items-center justify-between gap-3">
        <div>
          <div className="font-medium">{t('settings.guide.label')}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.guide.description')}
          </div>
        </div>
        <button
          type="button"
          data-testid="open-guide"
          onClick={() => openGuide('guide.html')}
          className="shrink-0 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {t('settings.guide.open')}
        </button>
      </div>

      <div className="arcline-settings-card flex items-center justify-between gap-3">
        <div>
          <div className="font-medium">{t('settings.startGuide.label')}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.startGuide.description')}
          </div>
        </div>
        <button
          type="button"
          data-testid="open-start-guide"
          onClick={() => openGuide('onboarding.html')}
          className="shrink-0 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {t('settings.startGuide.open')}
        </button>
      </div>

      <div className="arcline-settings-card flex items-center justify-between gap-3">
        <div>
          <label htmlFor="arcline-search-engine" className="font-medium">
            {t('settings.searchEngine.label')}
          </label>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.searchEngine.description')}
          </div>
        </div>
        <select
          id="arcline-search-engine"
          data-testid="search-engine-selector"
          value={settings.searchEngine}
          onChange={(e) =>
            onUpdateSettings({
              ...settings,
              searchEngine: e.target.value as SearchEngine,
            })
          }
          className="h-8 shrink-0 rounded-lg border px-2 text-[12px]"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          {SEARCH_ENGINE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="arcline-settings-card flex flex-col gap-2">
        <span className="text-[12px] font-semibold">{t('settings.theme.label')}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['system', t('settings.theme.system'), <Monitor key="m" size={13} />],
              ['light', t('settings.theme.light'), <Sun key="s" size={13} />],
              ['dark', t('settings.theme.dark'), <Moon key="d" size={13} />],
            ] as Array<[ThemeMode, string, React.ReactNode]>
          ).map(([mode, label, icon]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={settings.theme === mode}
              onClick={() => onUpdateSettings({ ...settings, theme: mode })}
              className="flex items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-medium transition-all cursor-pointer"
              style={{
                borderColor: settings.theme === mode ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor: settings.theme === mode ? 'var(--bg-active)' : 'var(--bg-canvas)',
              }}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="arcline-settings-card flex flex-col gap-2">
        <div>
          <div className="font-medium">{t('settings.commandBarMode.title')}</div>
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t('settings.commandBarMode.description')}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5" data-testid="command-bar-mode-selector">
          {(
            [
              ['popup', t('settings.commandBarMode.popup')],
              ['newtab', t('settings.commandBarMode.newtab')],
            ] as Array<[CommandBarOpenMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              data-testid={`command-bar-mode-${mode}`}
              aria-pressed={settings.commandBarOpenMode === mode}
              onClick={() => onUpdateSettings({ ...settings, commandBarOpenMode: mode })}
              className="flex cursor-pointer items-center justify-center rounded-lg border py-2 text-[12px] font-medium transition-all"
              style={{
                borderColor:
                  settings.commandBarOpenMode === mode ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor:
                  settings.commandBarOpenMode === mode ? 'var(--bg-active)' : 'var(--bg-canvas)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <WallpaperSettingsCard spaces={sidebarState.spaces} />

      <SettingToggle
        title={t('settings.topBar.title')}
        description={t('settings.topBar.description')}
        checked={settings.showTopBar}
        onChange={(next) => onUpdateSettings({ ...settings, showTopBar: next })}
      />

      <SettingToggle
        title={t('settings.collapsedFolders.title')}
        description={t('settings.collapsedFolders.description')}
        checked={settings.showOpenInCollapsedFolders}
        onChange={(next) => onUpdateSettings({ ...settings, showOpenInCollapsedFolders: next })}
      />

      <SettingToggle
        title={t('settings.emptySpacePage.title')}
        description={t('settings.emptySpacePage.description')}
        checked={settings.openEmptySpacePage}
        onChange={(next) => onUpdateSettings({ ...settings, openEmptySpacePage: next })}
      />

      <div className="arcline-settings-card flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-medium">{t('settings.tabSwitcherHotkey.title')}</div>
          <button
            type="button"
            className="h-8 shrink-0 rounded-lg border px-2 text-[12px]"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
            onClick={() => {
              void chrome.tabs.create({ url: SHORTCUTS_URL, active: true });
            }}
          >
            {t('settings.tabSwitcherHotkey.open')}
          </button>
        </div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.tabSwitcherHotkey.description')}
        </div>
      </div>

      <div className="arcline-settings-card flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="arcline-archive-hours" className="font-medium">
            {t('settings.autoArchive.title')}
          </label>
          <select
            id="arcline-archive-hours"
            value={settings.autoArchiveHours}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                autoArchiveHours: Number(e.target.value) as AutoArchiveHours,
              })
            }
            className="h-8 rounded-lg border px-2 text-[12px]"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            <option value={0}>{t('settings.autoArchive.off')}</option>
            <option value={12}>{t('settings.autoArchive.hours12')}</option>
            <option value={24}>{t('settings.autoArchive.hours24')}</option>
            <option value={168}>{t('settings.autoArchive.days7')}</option>
          </select>
        </div>
        <p className="m-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.autoArchive.description')}
        </p>
      </div>

      <SettingToggle
        title={t('settings.swipe.title')}
        description={t('settings.swipe.descriptionGeneral')}
        checked={settings.swipeToSwitchSpace}
        onChange={(next) => onUpdateSettings({ ...settings, swipeToSwitchSpace: next })}
      />
    </>
  );
}
