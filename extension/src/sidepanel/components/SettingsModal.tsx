import type { Settings, ArchivedTab, SidebarState, ImportedSidebar } from '../../core/types';
import { GeneralSettings } from './GeneralSettings';
import { InteractionSettings } from './InteractionSettings';
import { ArchiveSettings } from './ArchiveSettings';
import { ImportSettings } from './ImportSettings';
import { useSidebarDialog } from '../hooks/use-sidebar-dialog';
import {
  Archive,
  ExternalLink,
  Keyboard,
  MessageSquarePlus,
  MousePointer2,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useT } from '../../shared/i18n';
import { ShortcutSettingsPanel } from './ShortcutSettingsPanel';

export type SettingsTabId = 'general' | 'interaction' | 'archive' | 'import' | 'shortcuts';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  settings: Settings;
  archivedTabs: ArchivedTab[];
  sidebarState: SidebarState;
  onClose: (meta?: { backdropOutsideSidebar?: boolean }) => void;
  onUpdateSettings: (next: Settings) => void;
  onRestoreArchived: (archiveId: string) => void;
  onRemoveArchived: (archiveId: string) => void;
  onClearArchive: () => void;
  onConfirmImport: (data: ImportedSidebar) => Promise<void>;
  sidebarWidthPx?: number;
}

/** Read from the manifest so the label never drifts from the released version. */
const EXTENSION_VERSION = (() => {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return '';
  }
})();

export function SettingsModal({
  open,
  initialTab = 'general',
  settings,
  archivedTabs,
  sidebarState,
  onClose,
  onUpdateSettings,
  onRestoreArchived,
  onRemoveArchived,
  onClearArchive,
  onConfirmImport,
  sidebarWidthPx,
}: SettingsModalProps) {
  const t = useT();
  const titleId = useId();
  const { dialogRef, backdropCloseRef, dialogProps } = useSidebarDialog({
    sidebarWidthPx,
    onClose,
  });
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      backdropCloseRef.current = false;
      setTab(initialTab);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialTab]);

  const navItems: ReadonlyArray<{
    id: SettingsTabId;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'general',
      label: t('settings.nav.general'),
      shortLabel: t('settings.nav.generalShort'),
      icon: <SlidersHorizontal size={14} />,
    },
    {
      id: 'interaction',
      label: t('settings.nav.interaction'),
      shortLabel: t('settings.nav.interactionShort'),
      icon: <MousePointer2 size={14} />,
    },
    {
      id: 'archive',
      label: t('settings.nav.archive', { count: archivedTabs.length }),
      shortLabel: t('settings.nav.archive', { count: archivedTabs.length }),
      icon: <Archive size={14} />,
      badge: archivedTabs.length > 0 ? archivedTabs.length : undefined,
    },
    {
      id: 'import',
      label: t('settings.nav.import'),
      shortLabel: t('settings.nav.import'),
      icon: <Upload size={14} />,
    },
    {
      id: 'shortcuts',
      label: t('settings.nav.shortcuts'),
      shortLabel: t('settings.nav.shortcutsShort'),
      icon: <Keyboard size={14} />,
    },
  ];

  const activeNav = navItems.find((n) => n.id === tab) ?? navItems[0];

  return (
    <dialog
      {...dialogProps}
      aria-labelledby={titleId}
      data-arcline-settings-dialog="true"
      className="arcline-dialog arcline-settings-dialog"
    >
      <div className="arcline-settings-layout">
        {/* Desktop / Window-Centered Left Navigation Rail */}
        <aside
          className="arcline-settings-rail flex flex-col border-r p-3"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'color-mix(in oklch, var(--bg-canvas) 65%, transparent)',
          }}
        >
          <div className="mb-3 flex items-center gap-2 px-2 pt-1">
            <img
              src="icons/icon-32.png"
              alt=""
              width={20}
              height={20}
              className="rounded-md shadow-xs"
            />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold leading-tight">Arcline</div>
              <div className="text-[10.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                v{EXTENSION_VERSION}
              </div>
            </div>
          </div>

          <nav aria-label={t('settings.navLabel')} className="flex flex-col gap-0.5">
            {navItems.map((item) => {
              const selected = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  onClick={() => setTab(item.id)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: selected ? 'var(--bg-active)' : 'transparent',
                    color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                    boxShadow: selected ? 'var(--pill-shadow)' : 'none',
                  }}
                >
                  <span className="shrink-0 opacity-85">{item.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-auto flex flex-col gap-1.5 pt-2">
            <div
              className="flex flex-col gap-1 border-t pt-2.5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <a
                href="https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium no-underline transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <MessageSquarePlus size={13} className="shrink-0 opacity-85" />
                <span className="min-w-0 flex-1 truncate">{t('settings.feedback.form')}</span>
                <ExternalLink size={11} className="shrink-0 opacity-60" />
              </a>
              <a
                href="https://github.com/yama662607/Arcline/issues/new/choose"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium no-underline transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <ExternalLink size={12} className="shrink-0 opacity-75" />
                <span className="min-w-0 flex-1 truncate">{t('settings.feedback.github')}</span>
              </a>
            </div>
            <div
              className="rounded-lg px-2.5 py-1.5 text-[10.5px]"
              style={{ color: 'var(--text-muted)' }}
            >
              {t('settings.privacyNote')}
            </div>
          </div>
        </aside>

        {/* Right Detail Pane */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Header */}
          <div
            className="flex shrink-0 items-center justify-between border-b px-4 py-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="min-w-0">
              <h1 id={titleId} className="m-0 text-[14.5px] font-semibold">
                {t('settings.title')}
              </h1>
              <p
                className="arcline-settings-subtitle m-0 mt-0.5 text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {activeNav?.label}
              </p>
            </div>
            <button
              type="button"
              aria-label={t('settings.close')}
              onClick={() => dialogRef.current?.close()}
              className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={15} />
            </button>
          </div>

          {/* Compact Top Tabs (shown only in narrow Side Panel viewports < 540px) */}
          <div
            className="arcline-settings-compact-tabs arcline-hscroll flex shrink-0 gap-1 border-b px-3 py-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: tab === item.id ? 'var(--bg-active)' : 'transparent',
                  color: tab === item.id ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {item.shortLabel}
              </button>
            ))}
          </div>

          {/* Scrollable Body */}
          <div className="arcline-scroll arcline-settings-body flex min-h-0 flex-1 flex-col gap-3.5 p-4 text-[12.5px]">
            {tab === 'general' && (
              <GeneralSettings
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                sidebarState={sidebarState}
                close={() => dialogRef.current?.close()}
              />
            )}
            {tab === 'interaction' && (
              <InteractionSettings settings={settings} onUpdateSettings={onUpdateSettings} />
            )}
            {/* Keep search text and the selected import file across tab changes. */}
            <ArchiveSettings
              active={tab === 'archive'}
              archivedTabs={archivedTabs}
              onRestoreArchived={onRestoreArchived}
              onRemoveArchived={onRemoveArchived}
              onClearArchive={onClearArchive}
            />
            <ImportSettings
              active={tab === 'import'}
              open={open}
              initialTab={initialTab}
              sidebarState={sidebarState}
              onConfirmImport={onConfirmImport}
              close={() => dialogRef.current?.close()}
            />
            {tab === 'shortcuts' && (
              <div className="flex flex-col gap-3">
                <ShortcutSettingsPanel
                  settings={settings}
                  favorites={sidebarState.favorites}
                  onUpdateSettings={onUpdateSettings}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
