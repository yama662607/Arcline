import { HelpCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../shared/i18n';

const MIN_WIDTH_PX = 220;
const MAX_WIDTH_PX = 560;
const HELP_MIN_GUTTER_PX = 40;

interface NativeSidePanelChromeProps {
  widthPx: number;
  onResizeWidth: (nextWidthPx: number) => void;
  onCommitWidth: (nextWidthPx: number) => void;
}

/**
 * Right-edge drag handle and bottom-right explanation button for the browser's native Side Panel
 * fallback, keeping the sidebar aligned to its usual width so controls do not shift.
 */
export function NativeSidePanelChrome({
  widthPx,
  onResizeWidth,
  onCommitWidth,
}: NativeSidePanelChromeProps) {
  const t = useT();
  const [panelWidth, setPanelWidth] = useState(() => window.innerWidth);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLDivElement>(null);
  const helpBtnRef = useRef<HTMLButtonElement>(null);
  const widthRef = useRef(widthPx);
  widthRef.current = widthPx;

  useEffect(() => {
    const onResize = () => setPanelWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!helpOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setHelpOpen(false);
      helpBtnRef.current?.focus();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (helpRef.current?.contains(target) || helpBtnRef.current?.contains(target)) return;
      setHelpOpen(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [helpOpen]);

  const effectiveWidth = Math.min(widthPx, panelWidth);
  const gutterWidth = Math.max(0, panelWidth - effectiveWidth);
  const showHelp = gutterWidth >= HELP_MIN_GUTTER_PX;

  useEffect(() => {
    if (!showHelp && helpOpen) setHelpOpen(false);
  }, [showHelp, helpOpen]);

  const clampWidth = (raw: number) => {
    const max = Math.min(MAX_WIDTH_PX, window.innerWidth);
    const min = Math.min(MIN_WIDTH_PX, max);
    return Math.max(min, Math.min(max, Math.round(raw)));
  };

  return (
    <>
      <hr
        aria-orientation="vertical"
        aria-label={t('sidebar.nativeFallback.resizeLabel')}
        data-arcline-native-resize="true"
        className={`arcline-native-resize${resizingWidth !== null ? ' is-resizing' : ''}`}
        style={{ left: Math.max(0, effectiveWidth - 4) }}
        onPointerDown={(startEvent) => {
          if (startEvent.button !== 0) return;
          startEvent.preventDefault();
          startEvent.stopPropagation();
          const startWidth = widthRef.current;
          const startClientX = startEvent.clientX;
          let latest = clampWidth(startWidth);
          let moved = false;
          setResizingWidth(clampWidth(startWidth));
          const onMove = (ev: PointerEvent) => {
            if (!moved && Math.abs(ev.clientX - startClientX) < 1) return;
            moved = true;
            latest = clampWidth(ev.clientX);
            setResizingWidth(latest);
            onResizeWidth(latest);
          };
          const cleanup = () => {
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
            window.removeEventListener('pointercancel', onCancel, true);
            setResizingWidth(null);
          };
          const onUp = () => {
            cleanup();
            if (moved && latest !== startWidth) onCommitWidth(latest);
          };
          const onCancel = () => {
            cleanup();
            if (moved) onResizeWidth(startWidth);
          };
          window.addEventListener('pointermove', onMove, true);
          window.addEventListener('pointerup', onUp, true);
          window.addEventListener('pointercancel', onCancel, true);
        }}
      />

      {resizingWidth !== null && (
        <output aria-live="polite" className="arcline-native-resize-badge">
          {resizingWidth}px
        </output>
      )}

      {showHelp && (
        <div className="arcline-native-help-wrap">
          {helpOpen && (
            <div
              ref={helpRef}
              role="dialog"
              aria-label={t('sidebar.nativeFallback.helpTitle')}
              data-arcline-native-help-dialog="true"
              className="arcline-native-help-card"
            >
              <div className="font-semibold">{t('sidebar.nativeFallback.helpTitle')}</div>
              <p className="m-0 mt-1.5 leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                {t('sidebar.nativeFallback.helpBody')}
              </p>
            </div>
          )}
          <button
            ref={helpBtnRef}
            type="button"
            data-arcline-native-help="true"
            aria-label={t('sidebar.nativeFallback.helpButton')}
            aria-expanded={helpOpen}
            title={t('sidebar.nativeFallback.helpButton')}
            onClick={() => setHelpOpen((prev) => !prev)}
            className="arcline-native-help-btn"
          >
            <HelpCircle size={16} strokeWidth={1.8} />
          </button>
        </div>
      )}
    </>
  );
}
