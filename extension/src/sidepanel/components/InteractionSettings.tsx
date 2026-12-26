import type { Settings } from '../../core/types';
import { SettingToggle, ToggleSwitch } from './SettingToggle';
import { useT } from '../../shared/i18n';

export function InteractionSettings({
  settings,
  onUpdateSettings,
}: {
  settings: Settings;
  onUpdateSettings: (next: Settings) => void;
}) {
  const t = useT();
  return (
    <>
      <div className="arcline-settings-card flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-medium">{t('settings.edgeHover.title')}</div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t('settings.edgeHover.description')}
            </div>
          </div>
          <ToggleSwitch
            checked={settings.edgeHoverEnabled}
            ariaLabel={t('settings.edgeHover.title')}
            onChange={(next) => onUpdateSettings({ ...settings, edgeHoverEnabled: next })}
          />
        </div>

        {settings.edgeHoverEnabled && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="flex flex-col gap-1">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t('settings.edgeHover.triggerWidth')}
              </span>
              <select
                aria-label={t('settings.edgeHover.triggerWidthAria')}
                value={settings.edgeTriggerWidthPx}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    edgeTriggerWidthPx: Number(e.target.value),
                  })
                }
                className="h-8 rounded-lg border px-2 text-[11.5px]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value={3}>3px</option>
                <option value={6}>{t('settings.recommendedValue', { value: '6px' })}</option>
                <option value={10}>10px</option>
                <option value={16}>16px</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t('settings.edgeHover.openDelay')}
              </span>
              <select
                aria-label={t('settings.edgeHover.openDelayAria')}
                value={settings.edgeOpenDelayMs}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    edgeOpenDelayMs: Number(e.target.value),
                  })
                }
                className="h-8 rounded-lg border px-2 text-[11.5px]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value={0}>0ms</option>
                <option value={90}>{t('settings.recommendedValue', { value: '90ms' })}</option>
                <option value={160}>160ms</option>
                <option value={260}>260ms</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t('settings.edgeHover.closeDelay')}
              </span>
              <select
                aria-label={t('settings.edgeHover.closeDelayAria')}
                value={settings.edgeCloseDelayMs}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    edgeCloseDelayMs: Number(e.target.value),
                  })
                }
                className="h-8 rounded-lg border px-2 text-[11.5px]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value={150}>150ms</option>
                <option value={260}>{t('settings.recommendedValue', { value: '260ms' })}</option>
                <option value={450}>450ms</option>
                <option value={700}>700ms</option>
              </select>
            </label>
          </div>
        )}
      </div>

      <SettingToggle
        title={t('settings.swipe.title')}
        description={t('settings.swipe.descriptionInteraction')}
        ariaLabel={t('settings.swipe.interactionAria')}
        checked={settings.swipeToSwitchSpace}
        onChange={(next) => onUpdateSettings({ ...settings, swipeToSwitchSpace: next })}
      />

      <SettingToggle
        title={t('settings.emptySpacePage.title')}
        description={t('settings.emptySpacePage.interactionDescription')}
        ariaLabel={t('settings.emptySpacePage.interactionAria')}
        checked={settings.openEmptySpacePage}
        onChange={(next) => onUpdateSettings({ ...settings, openEmptySpacePage: next })}
      />

      <SettingToggle
        title={t('settings.sidebarDocked.title')}
        description={t('settings.sidebarDocked.description')}
        checked={settings.sidebarDocked}
        onChange={(next) => onUpdateSettings({ ...settings, sidebarDocked: next })}
      />

      <SettingToggle
        title={t('settings.switcherPreviews.title')}
        description={t('settings.switcherPreviews.description')}
        checked={settings.switcherPreviews}
        onChange={(next) => onUpdateSettings({ ...settings, switcherPreviews: next })}
      />

      <div className="arcline-settings-card flex flex-col gap-1.5 text-[11.5px]">
        <div className="font-semibold">{t('settings.brave.title')}</div>
        <ol
          className="m-0 flex list-decimal flex-col gap-1 pl-4"
          style={{ color: 'var(--text-muted)' }}
        >
          <li>
            <code>brave://settings/appearance</code> {t('settings.brave.step1')}
          </li>
          <li>
            {t('settings.brave.step2Pre')} <strong>{t('settings.brave.step2Strong')}</strong>{' '}
            {t('settings.brave.step2Post')}
          </li>
          <li>
            {t('settings.brave.step3Pre')}
            <code>brave://</code>
            {t('settings.brave.step3Mid')}
            <code>⌃G</code> {t('settings.brave.step3Post')}
          </li>
        </ol>
      </div>
    </>
  );
}
