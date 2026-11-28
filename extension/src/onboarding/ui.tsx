import type { ReactNode, RefObject } from 'react';

export function Keycaps({
  keys,
  label,
  size = 'md',
}: {
  keys: string[];
  label?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <span
      className="onb-keycaps"
      data-size={size}
      role="img"
      aria-label={label ?? keys.join(' + ')}
    >
      {keys.map((key, i) => (
        <kbd key={`${key}-${i}`} className="onb-keycap">
          {key}
        </kbd>
      ))}
    </span>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  testId,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  label: string;
  testId?: string;
}) {
  return (
    <fieldset className="onb-segmented" aria-label={label} data-testid={testId}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="onb-segment"
          aria-pressed={value === option.value}
          data-value={option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * Every step is the same shape: a title, one subtitle line, and one large main area.
 * Nothing else.
 */
export function StepLayout({
  title,
  subtitle,
  headingRef,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  headingRef: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  return (
    <div className="onb-step">
      <header className="onb-step-head">
        <h1 ref={headingRef} tabIndex={-1} className="onb-title">
          {title}
        </h1>
        {subtitle && <p className="onb-subtitle">{subtitle}</p>}
      </header>
      <div className="onb-step-body">{children}</div>
    </div>
  );
}
