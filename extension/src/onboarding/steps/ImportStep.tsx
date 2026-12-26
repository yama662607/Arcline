import { Check, FolderOpen } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { ArcImportError, filterImportedSidebar, parseArcSidebar } from '../../core/arc-import';
import type { ImportedSidebar } from '../../core/types';
import { getCurrentWindowId, sendCommand } from '../../shared/api';
import { useT } from '../../shared/i18n';
import { ImportDetails } from '../ImportDetails';
import { ARC_SIDEBAR_PATHS, copyText, defaultArcPathOs } from '../../shared/host-browser';
import { Keycaps, StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

type ErrorKey =
  | 'onboarding.import.error.json'
  | 'onboarding.import.error.format'
  | 'onboarding.import.error.failed';

interface ImportStepProps extends StepProps {
  imported: boolean;
  /** Called after a successful import; the guide moves straight on to the next step. */
  onImported: () => void;
}

/** Sensible defaults instead of options: every Space, favorites, and the usual cleanup. */
function parse(json: unknown): ImportedSidebar {
  const parsed = parseArcSidebar(json, {
    skipEmptyFolders: true,
    skipGoogleSearches: true,
    dedupeWithinSpace: true,
    skipBrokenLocalFiles: true,
  });
  return filterImportedSidebar(parsed, new Set(parsed.spaces.map((_, i) => i)), true);
}

export function ImportStep({ headingRef, imported, onImported }: ImportStepProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const os = useMemo(() => defaultArcPathOs(), []);
  const [data, setData] = useState<ImportedSidebar | null>(null);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [importing, setImporting] = useState(false);

  /** Copy the (hidden) Library path first so the dialog keystrokes can paste it. */
  const pickFile = async () => {
    await copyText(ARC_SIDEBAR_PATHS[os]);
    if (inputRef.current) inputRef.current.value = '';
    inputRef.current?.click();
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setData(parse(JSON.parse(await file.text())));
    } catch (err) {
      setData(null);
      setError(
        err instanceof ArcImportError
          ? 'onboarding.import.error.format'
          : 'onboarding.import.error.json',
      );
    }
  };

  const runImport = async () => {
    if (!data) return;
    setImporting(true);
    setError(null);
    try {
      const windowId = await getCurrentWindowId();
      await sendCommand({ type: 'importArc', windowId, data });
      onImported();
    } catch {
      setError('onboarding.import.error.failed');
    } finally {
      setImporting(false);
    }
  };

  const subtitle = imported
    ? t('onboarding.import.done')
    : data
      ? t('onboarding.import.ready')
      : t('onboarding.import.subtitle');

  return (
    <StepLayout title={t('onboarding.import.title')} subtitle={subtitle} headingRef={headingRef}>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="onboarding-file-input"
        onChange={(e) => void readFile(e.target.files?.[0])}
      />

      {imported ? (
        <div className="onb-stack" data-testid="onboarding-import-success">
          <span className="onb-success-ring">
            <Check size={30} strokeWidth={2.6} aria-hidden="true" />
          </span>
        </div>
      ) : data ? (
        <div className="onb-stack onb-stack-tight" data-testid="onboarding-import-preview">
          <ImportDetails data={data} />
          <div className="onb-row">
            <button
              type="button"
              className="onb-btn onb-btn-accent onb-btn-lg"
              data-testid="onboarding-import"
              disabled={importing}
              onClick={() => void runImport()}
            >
              {importing ? t('onboarding.import.importing') : t('onboarding.import.action')}
            </button>
            <button
              type="button"
              className="onb-btn onb-btn-ghost onb-btn-lg"
              disabled={importing}
              onClick={() => void pickFile()}
            >
              {t('onboarding.import.another')}
            </button>
          </div>
        </div>
      ) : (
        <div className="onb-stack">
          <ol className="onb-sequence" data-testid="onboarding-import-keys">
            {os === 'mac' ? (
              <>
                <li>
                  <Keycaps size="lg" keys={['⌘', '⇧', 'G']} />
                </li>
                <li>
                  <Keycaps size="lg" keys={['⌘', 'V']} />
                </li>
                <li>
                  <Keycaps size="lg" keys={['Return']} />
                </li>
                <li>
                  <span className="onb-fake-button">{t('onboarding.import.open')}</span>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Keycaps size="lg" keys={['Ctrl', 'V']} />
                </li>
                <li>
                  <Keycaps size="lg" keys={['Enter']} />
                </li>
              </>
            )}
          </ol>
          <button
            type="button"
            className="onb-btn onb-btn-accent onb-btn-lg"
            data-testid="onboarding-pick"
            onClick={() => void pickFile()}
          >
            <FolderOpen size={18} aria-hidden="true" />
            <span>{t('onboarding.import.pick')}</span>
          </button>
          <p className="onb-hint onb-hint-narrow" data-testid="onboarding-import-why">
            {t('onboarding.import.why')}
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="onb-error" data-testid="onboarding-import-error">
          {t(error)}
        </p>
      )}
    </StepLayout>
  );
}
