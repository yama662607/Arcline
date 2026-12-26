export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className="arcline-switch shrink-0 cursor-pointer"
      data-checked={checked ? 'true' : 'false'}
    >
      <span className="arcline-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function SettingToggle({
  title,
  description,
  ariaLabel = title,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  ariaLabel?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="arcline-settings-card flex items-center justify-between gap-3">
      <div>
        <div className="font-medium">{title}</div>
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {description}
        </div>
      </div>
      <ToggleSwitch checked={checked} ariaLabel={ariaLabel} onChange={onChange} />
    </div>
  );
}
