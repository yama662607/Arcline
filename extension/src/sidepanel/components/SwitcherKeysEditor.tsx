import { Plus, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import type { MessageKey } from '../../core/i18n';
import { IS_MAC } from '../../core/platform';
import {
  formatSwitcherKey,
  isBindableSwitcherKey,
  resolveSwitcherKeys,
  MAX_SWITCHER_KEYS_PER_NAV,
  SWITCHER_NAVS,
  type SwitcherKeyBindings,
  type SwitcherNav,
  switcherKeyToken,
} from '../../core/tab-switcher';
import type { Settings } from '../../core/types';
import { useT } from '../../shared/i18n';

const NAV_LABEL: Record<SwitcherNav, MessageKey> = {
  next: 'settings.switcherKeys.next',
  prev: 'settings.switcherKeys.prev',
  right: 'settings.switcherKeys.right',
  left: 'settings.switcherKeys.left',
  down: 'settings.switcherKeys.down',
  up: 'settings.switcherKeys.up',
};

/** One-click sets of keys; each replaces every direction. */
const PRESETS: ReadonlyArray<{ id: string; label: MessageKey; keys: SwitcherKeyBindings }> = [
  {
    id: 'emacs',
    label: 'settings.switcherKeys.presetEmacs',
    keys: {
      next: ['KeyQ', 'Tab'],
      prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
      right: ['KeyF', 'ArrowRight'],
      left: ['KeyB', 'ArrowLeft'],
      down: ['KeyN', 'ArrowDown'],
      up: ['KeyP', 'ArrowUp'],
    },
  },
  {
    id: 'vim',
    label: 'settings.switcherKeys.presetVim',
    keys: {
      next: ['KeyQ', 'Tab'],
      prev: ['KeyA', 'Shift+KeyQ', 'Shift+Tab'],
      right: ['KeyL', 'ArrowRight'],
      left: ['KeyH', 'ArrowLeft'],
      down: ['KeyJ', 'ArrowDown'],
      up: ['KeyK', 'ArrowUp'],
    },
  },
  {
    id: 'wasd',
    label: 'settings.switcherKeys.presetWasd',
    keys: {
      next: ['KeyQ', 'Tab'],
      prev: ['Shift+KeyQ', 'Shift+Tab'],
      right: ['KeyD', 'ArrowRight'],
      left: ['KeyA', 'ArrowLeft'],
      down: ['KeyS', 'ArrowDown'],
      up: ['KeyW', 'ArrowUp'],
    },
  },
  {
    id: 'arrows',
    label: 'settings.switcherKeys.presetArrows',
    keys: {
      next: ['Tab'],
      prev: ['Shift+Tab'],
      right: ['ArrowRight'],
      left: ['ArrowLeft'],
      down: ['ArrowDown'],
      up: ['ArrowUp'],
    },
  },
];

/** Off macOS, Ctrl+W, Ctrl+N and Ctrl+T are the browser's own: a page cannot keep them. */
const BROWSER_OWN_KEY = /(^|\+)Key[WNT]$/;

/** Whether a key may be bound: not one the browser keeps to itself on this platform. */
export function canBindSwitcherKey(token: string, isMac: boolean): boolean {
  return isBindableSwitcherKey(token) && (isMac || !BROWSER_OWN_KEY.test(token));
}

/** The presets a platform can use without closing tabs or opening windows. */
export function switcherPresets(isMac: boolean) {
  if (isMac) return PRESETS;
  return PRESETS.filter(
    (p) => !Object.values(p.keys).some((keys) => keys.some((k) => BROWSER_OWN_KEY.test(k))),
  );
}

interface Props {
  settings: Settings;
  onUpdateSettings: (next: Settings) => void;
}

/** Settings → Shortcuts: which keys move the Tab Switcher's selection while it is held open. */
export function SwitcherKeysEditor({ settings, onUpdateSettings }: Props) {
  const t = useT();
  const [recording, setRecording] = useState<SwitcherNav | null>(null);
  const keys = resolveSwitcherKeys(settings.switcherKeys, IS_MAC);
  const isDefault = settings.switcherKeys === null;

  const save = (next: SwitcherKeyBindings | null) =>
    onUpdateSettings({ ...settings, switcherKeys: next });

  const add = (nav: SwitcherNav, token: string) => {
    // A key moves one way only: taking it here removes it from the other directions.
    const next = {} as SwitcherKeyBindings;
    for (const n of SWITCHER_NAVS) next[n] = keys[n].filter((k) => k !== token);
    // Settings keep at most eight per direction; a ninth would vanish on reload.
    next[nav] = [...next[nav], token].slice(-MAX_SWITCHER_KEYS_PER_NAV);
    save(next);
  };

  const remove = (nav: SwitcherNav, token: string) =>
    save({ ...keys, [nav]: keys[nav].filter((k) => k !== token) });

  const onRecordKeyDown = (nav: SwitcherNav, e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setRecording(null);
      return;
    }
    const token = switcherKeyToken(e);
    if (!token) return;
    e.preventDefault();
    e.stopPropagation();
    if (canBindSwitcherKey(token, IS_MAC)) add(nav, token);
    setRecording(null);
  };

  return (
    <div className="flex flex-col gap-2" data-testid="switcher-keys">
      <p className="m-0 text-[11px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
        {t('settings.switcherKeys.hint')}
      </p>
      <div className="flex flex-wrap gap-1">
        {switcherPresets(IS_MAC).map((p) => (
          <button
            key={p.id}
            type="button"
            data-testid={`switcher-preset-${p.id}`}
            onClick={() => save(p.keys)}
            className="cursor-pointer rounded-md border px-2 py-1 text-[10.5px] font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {t(p.label)}
          </button>
        ))}
        {!isDefault && (
          <button
            type="button"
            data-testid="switcher-keys-reset"
            onClick={() => save(null)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            <RotateCcw size={10} aria-hidden="true" />
            {t('settings.switcherKeys.reset')}
          </button>
        )}
      </div>
      <div
        className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-lg border"
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
      >
        {SWITCHER_NAVS.map((nav) => (
          <div
            key={nav}
            className="flex items-center gap-2 px-2.5 py-1.5"
            data-testid={`switcher-keys-${nav}`}
          >
            <div className="w-[104px] shrink-0 text-[12px] font-medium">{t(NAV_LABEL[nav])}</div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {keys[nav].map((k) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-0.5 rounded-md border py-0.5 pr-0.5 pl-1.5 font-mono text-[11px]"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  {formatSwitcherKey(k, IS_MAC)}
                  <button
                    type="button"
                    aria-label={t('settings.switcherKeys.remove', {
                      key: formatSwitcherKey(k, IS_MAC),
                    })}
                    onClick={() => remove(nav, k)}
                    className="flex size-4 cursor-pointer items-center justify-center rounded border-0 bg-transparent hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X size={9} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                data-testid={`switcher-keys-add-${nav}`}
                onClick={() => setRecording(recording === nav ? null : nav)}
                onBlur={() => {
                  if (recording === nav) setRecording(null);
                }}
                onKeyDown={(e) => {
                  if (recording === nav) onRecordKeyDown(nav, e);
                }}
                className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-md border px-1.5 text-[10.5px] outline-none"
                style={{
                  borderColor: recording === nav ? 'var(--accent)' : 'var(--border-subtle)',
                  color: recording === nav ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {recording === nav ? (
                  t('settings.switcherKeys.pressKey')
                ) : (
                  <>
                    <Plus size={10} aria-hidden="true" />
                    {t('settings.switcherKeys.add')}
                  </>
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="m-0 text-[10.5px] leading-[1.5]" style={{ color: 'var(--text-muted)' }}>
        {t('settings.switcherKeys.fixed')}
      </p>
    </div>
  );
}
