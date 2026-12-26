import { FRAME_MESSAGE } from '../core/frame-messages';
import { ImagePlus, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildSpaceBackgroundCss } from '../core/space-theme';
import { resolveEffectiveWallpaper, WALLPAPER_VERSION_KEY } from '../shared/wallpapers';
import { WallpaperSettingsCard } from '../shared/WallpaperSettingsCard';
import { useT } from '../shared/i18n';
import { CommandBar } from './CommandBar';
import { commandBarInitiallyVisible, type StartPageMode } from './mode';
import { useCommandBarHost } from './use-command-bar-host';
import { useDismissLayers } from './use-dismiss';

type PageMode = Exclude<StartPageMode, { kind: 'modal' }>;

/** Per-Space or global wallpaper (image / animated GIF), live-updated from Settings. */
function useWallpaper(spaceId: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && WALLPAPER_VERSION_KEY in changes) setVersion((v) => v + 1);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    let active = true;
    void resolveEffectiveWallpaper(spaceId).then((record) => {
      if (active) setUrl(record?.dataUrl ?? null);
    });
    return () => {
      active = false;
    };
    // `version` re-resolves after a wallpaper change elsewhere
  }, [spaceId, version]);

  return url;
}

/**
 * Start page for every non-iframe mode: Space empty canvas, New Tab Command Bar and the popup
 * window. Owns the background (theme gradient, grain, wallpaper) and the wallpaper customizer.
 */
export function StartPage({ mode }: { mode: PageMode }) {
  const t = useT();
  const [barVisible, setBarVisible] = useState(() => commandBarInitiallyVisible(mode));
  const [wallpaperMenuOpen, setWallpaperMenuOpen] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const customizeRef = useRef<HTMLDivElement>(null);

  const hideBar = useCallback(() => setBarVisible(false), []);
  const host = useCommandBarHost(mode, hideBar);
  const { space, resolvedScheme } = host;
  const wallpaperUrl = useWallpaper(space?.id);

  // The overlay content script (also loaded on this page) toggles the bar via a DOM event
  useEffect(() => {
    const onCommandBarEvent = (e: Event) => {
      const action = (e as CustomEvent<'open' | 'toggle' | 'close'>).detail ?? 'open';
      if (action === 'close') setBarVisible(false);
      else setBarVisible((prev) => (action === 'toggle' ? !prev : true));
    };
    window.addEventListener(FRAME_MESSAGE.emptySpaceCommandBar, onCommandBarEvent);
    return () => window.removeEventListener(FRAME_MESSAGE.emptySpaceCommandBar, onCommandBarEvent);
  }, []);

  // Layers, topmost first (see the Escape priority table in use-dismiss.ts)
  useDismissLayers([
    {
      open: wallpaperMenuOpen,
      insideRefs: [customizeRef],
      onDismiss: () => setWallpaperMenuOpen(false),
      escape: true,
    },
    {
      open: barVisible,
      insideRefs: [cardRef, customizeRef],
      // Outside click hides the bar on the page (the page itself stays); popup windows close.
      onDismiss: mode.kind === 'popup' ? host.cancel : hideBar,
      // Esc always leaves per mode (New Tab returns to the origin tab, canvas hides the bar)
      escape: true,
      onEscape: host.cancel,
      escapeYieldsToInputs: true,
    },
    {
      // New Tab Command Bar with the bar hidden: Esc still returns to the origin tab
      open: mode.kind === 'newtab' && !barVisible,
      insideRefs: [],
      onDismiss: host.cancel,
      outsideClick: false,
      escape: true,
    },
  ]);

  const theme = space?.theme;
  const customBackground = theme
    ? buildSpaceBackgroundCss(theme, resolvedScheme, false)
    : undefined;
  const grainOpacity = theme ? Math.min(0.32, (theme.grain / 100) * 0.28) : 0.08;
  const isPopup = mode.kind === 'popup';

  return (
    <div
      data-arcline-empty-space="true"
      data-arcline-command-bar={barVisible ? 'true' : 'false'}
      data-arcline-command-mode="page"
      data-start-page-mode={mode.kind}
      data-space-name={space?.name ?? ''}
      className={`arcline-shell relative flex min-h-screen w-full flex-col items-center justify-start overflow-x-hidden overflow-y-auto px-5 ${isPopup ? 'pt-6 pb-6' : 'pt-[24vh] pb-10'}`}
      style={
        wallpaperUrl
          ? { background: '#0e0e11' }
          : customBackground
            ? { backgroundImage: customBackground }
            : undefined
      }
    >
      {wallpaperUrl && (
        <>
          <img
            src={wallpaperUrl}
            alt=""
            aria-hidden="true"
            data-testid="empty-space-wallpaper"
            className="pointer-events-none fixed inset-0 h-full w-full object-cover"
          />
          {barVisible && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0"
              style={{ background: 'rgba(10, 10, 14, 0.28)' }}
            />
          )}
        </>
      )}
      {!wallpaperUrl && grainOpacity > 0.01 && (
        <div aria-hidden="true" className="arcline-grain-layer" style={{ opacity: grainOpacity }} />
      )}

      {barVisible && host.loaded && (
        <div className="relative z-10 flex w-full max-w-[700px] flex-col">
          <CommandBar
            windowId={host.windowId}
            state={host.state}
            space={space}
            settings={host.settings}
            openTabs={host.openTabs}
            archived={host.archived}
            cardRef={cardRef}
            onCancel={host.cancel}
            onExecute={host.execute}
            onNavigate={host.navigate}
          />
        </div>
      )}

      {!isPopup && (
        <div ref={customizeRef} className="fixed right-5 bottom-5 z-20 flex flex-col items-end">
          {wallpaperMenuOpen && (
            <div
              role="dialog"
              aria-label={t('commandBar.customizeWallpaper')}
              data-testid="wallpaper-customize-popover"
              className="mb-2.5 w-[348px] max-w-[calc(100vw-2.5rem)] rounded-2xl border p-3 shadow-2xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
                WebkitBackdropFilter: 'blur(24px) saturate(1.2)',
                backdropFilter: 'blur(24px) saturate(1.2)',
              }}
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[12px] font-semibold">
                  {t('commandBar.customizeWallpaper')}
                </span>
                <button
                  type="button"
                  aria-label={t('commandBar.clear')}
                  onClick={() => setWallpaperMenuOpen(false)}
                  className="grid size-6 cursor-pointer place-items-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X size={13} />
                </button>
              </div>
              <WallpaperSettingsCard spaces={host.state.spaces} />
            </div>
          )}

          <button
            type="button"
            data-testid="wallpaper-customize-btn"
            aria-label={t('commandBar.customizeWallpaper')}
            aria-expanded={wallpaperMenuOpen}
            title={t('commandBar.customizeWallpaperTitle')}
            onClick={() => setWallpaperMenuOpen((open) => !open)}
            className="group flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium shadow-lg transition-all hover:scale-[1.03] active:scale-[0.97]"
            style={{
              backgroundColor: wallpaperMenuOpen
                ? 'rgba(28, 28, 32, 0.92)'
                : 'rgba(24, 24, 28, 0.62)',
              borderColor: 'rgba(255, 255, 255, 0.16)',
              color: 'rgba(255, 255, 255, 0.88)',
              WebkitBackdropFilter: 'blur(16px) saturate(1.2)',
              backdropFilter: 'blur(16px) saturate(1.2)',
            }}
          >
            <ImagePlus size={15} strokeWidth={2} aria-hidden="true" />
            <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-200 group-hover:max-w-[140px] group-hover:opacity-100">
              {t('commandBar.customizeWallpaper')}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
