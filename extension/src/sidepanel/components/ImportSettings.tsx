import type { ImportedSidebar, SidebarState } from '../../core/types';
import type { SettingsTabId } from './SettingsModal';
import { Check, Copy, Download, FolderOpen, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArcImportError, filterImportedSidebar, parseArcSidebar } from '../../core/arc-import';
import { ARC_SIDEBAR_PATHS, type ArcPathOs, defaultArcPathOs } from '../../shared/host-browser';
import { downloadJson } from '../download-json';
import { useT } from '../../shared/i18n';
import { ArcImportPreview } from './ArcImportPreview';

export function ImportSettings({
  active,
  open,
  initialTab,
  onConfirmImport,
  sidebarState,
  close,
}: {
  active: boolean;
  open: boolean;
  initialTab: SettingsTabId;
  onConfirmImport: (data: ImportedSidebar) => Promise<void>;
  sidebarState: SidebarState;
  close: () => void;
}) {
  const t = useT();
  const importInputRef = useRef<HTMLInputElement>(null);
  const [pathOs, setPathOs] = useState<ArcPathOs>(() => defaultArcPathOs());
  const [rawJson, setRawJson] = useState<unknown | null>(null);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [skipSearches, setSkipSearches] = useState(true);
  const [dedupe, setDedupe] = useState(true);
  const [selectedSpaces, setSelectedSpaces] = useState<ReadonlySet<number>>(() => new Set());
  const [includeFavorites, setIncludeFavorites] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const activeArcPath = ARC_SIDEBAR_PATHS[pathOs];

  useEffect(() => {
    if (open) setError(null);
  }, [open, initialTab]);
  const { parsed, parseError } = useMemo<{
    parsed: ImportedSidebar | null;
    parseError: string | null;
  }>(() => {
    if (!rawJson) return { parsed: null, parseError: error };
    try {
      return {
        parsed: parseArcSidebar(rawJson, {
          skipEmptyFolders: skipEmpty,
          skipGoogleSearches: skipSearches,
          dedupeWithinSpace: dedupe,
          skipBrokenLocalFiles: true,
        }),
        parseError: error,
      };
    } catch (err) {
      return {
        parsed: null,
        parseError: err instanceof ArcImportError ? err.message : t('settings.import.errorParse'),
      };
    }
  }, [rawJson, skipEmpty, skipSearches, dedupe, error, t]);

  useEffect(() => {
    if (!parsed) {
      setSelectedSpaces(new Set());
      return;
    }
    setSelectedSpaces(new Set(parsed.spaces.map((_, idx) => idx)));
    setIncludeFavorites(true);
  }, [parsed?.spaces.length, rawJson]);

  const filteredImport = useMemo(
    () => (parsed ? filterImportedSidebar(parsed, selectedSpaces, includeFavorites) : null),
    [parsed, selectedSpaces, includeFavorites],
  );
  const nothingSelected =
    filteredImport !== null &&
    filteredImport.spaces.length === 0 &&
    filteredImport.favorites.length === 0;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportFileName(file.name);
    try {
      const text = await file.text();
      setRawJson(JSON.parse(text));
    } catch {
      setRawJson(null);
      setImportFileName(null);
      setError(t('settings.import.errorFile'));
    }
  };

  const handleImport = async () => {
    if (!filteredImport || nothingSelected) return;
    setImporting(true);
    try {
      await onConfirmImport(filteredImport);
      setRawJson(null);
      setImportFileName(null);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings.import.errorFailed'));
    } finally {
      setImporting(false);
    }
  };

  const toggleImportSpace = (idx: number) => {
    setSelectedSpaces((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      favorites: sidebarState.favorites.map(({ title, url }) => ({ title, url })),
      spaces: sidebarState.spaces.map(({ name, hue, icon, theme, pinned }) => ({
        name,
        hue,
        icon,
        theme,
        pinned,
      })),
    };
    downloadJson(`arcline-backup-${new Date().toISOString().slice(0, 10)}.json`, payload);
  };

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(activeArcPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const copyAndPickFile = async () => {
    await copyPath();
    importInputRef.current?.click();
  };

  if (!active) return null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.import.introPre')} <code>StorableSidebar.json</code>{' '}
          {t('settings.import.introPost')}
        </p>
        <div
          className="inline-flex rounded-lg border p-0.5 text-[11px]"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-canvas)',
          }}
        >
          {(['mac', 'windows'] as const).map((os) => (
            <button
              key={os}
              type="button"
              onClick={() => setPathOs(os)}
              className="cursor-pointer rounded-md border-0 px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: pathOs === os ? 'var(--bg-surface)' : 'transparent',
                color: pathOs === os ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {os === 'mac' ? 'macOS' : 'Windows'}
            </button>
          ))}
        </div>
      </div>

      <div
        className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px]"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-canvas)',
        }}
      >
        <code className="truncate">{activeArcPath}</code>
        <button
          type="button"
          onClick={copyPath}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--accent)' }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? t('settings.import.copied') : t('settings.import.copyPath')}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void copyAndPickFile()}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <FolderOpen size={13} />
          <span>{t('onboarding.import.copyAndPick')}</span>
        </button>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {pathOs === 'mac'
            ? t('onboarding.import.where.finder')
            : t('onboarding.import.where.explorer')}
        </span>
      </div>

      <label
        className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-4 transition-colors hover:bg-[var(--bg-hover)]"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <Upload size={18} style={{ color: 'var(--accent)' }} />
        <span className="font-medium">{importFileName ?? t('settings.import.pickFile')}</span>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t('settings.import.pickFileHint')}
        </span>
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="sr-only"
        />
      </label>

      {parseError && (
        <p className="m-0 rounded-lg bg-red-500/15 px-3 py-2 text-[12px] text-red-500">
          {parseError}
        </p>
      )}

      {parsed && (
        <div
          className="rounded-xl border p-3 text-[12px]"
          style={{
            borderColor: 'var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div className="mb-2 font-semibold">{t('settings.import.previewTitle')}</div>
          <ArcImportPreview
            parsed={parsed}
            selectedSpaceIndices={selectedSpaces}
            onToggleSpace={toggleImportSpace}
            onSelectAllSpaces={() => setSelectedSpaces(new Set(parsed.spaces.map((_, i) => i)))}
            onClearSpaces={() => setSelectedSpaces(new Set())}
            includeFavorites={includeFavorites}
            onToggleFavorites={setIncludeFavorites}
            compact
            cleanup={{
              skipEmpty,
              skipSearches,
              dedupe,
              onSkipEmpty: setSkipEmpty,
              onSkipSearches: setSkipSearches,
              onDedupe: setDedupe,
            }}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleExportBackup}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] transition-colors hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <Download size={13} />
          <span>{t('settings.import.exportBackup')}</span>
        </button>
        <button
          type="button"
          disabled={!filteredImport || nothingSelected || importing}
          onClick={handleImport}
          className="cursor-pointer rounded-lg px-4 py-1.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {importing ? t('settings.import.running') : t('settings.import.run')}
        </button>
      </div>
    </>
  );
}
