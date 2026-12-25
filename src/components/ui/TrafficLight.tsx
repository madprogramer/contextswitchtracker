'use client';

import { PRIVACY_LEVELS, type PrivacyLevel } from '@/lib/utils/schedule';

const COLORS: Record<PrivacyLevel, { on: string; off: string }> = {
  full: { on: 'bg-green-500 border-green-600', off: 'bg-green-100 border-green-200' },
  partial: { on: 'bg-yellow-400 border-yellow-500', off: 'bg-yellow-100 border-yellow-200' },
  busy: { on: 'bg-red-500 border-red-600', off: 'bg-red-100 border-red-200' },
};

type Props = {
  value: PrivacyLevel;
  onChange?: (level: PrivacyLevel) => void;
  /** What the light applies to, for tooltips/screen readers (e.g. "Mon 2026-12-14"). */
  label?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  showText?: boolean;
};

/**
 * Transparency picker: green = full (prefixed title + notes, long descriptions
 * shortened), yellow = partial (shortened title + description excerpt, close
 * events merged), red = busy (prefixed "Busy" block only). Read-only when
 * `onChange` is omitted.
 */
export function TrafficLight({ value, onChange, label, size = 'sm', disabled, showText }: Props) {
  const dot = size === 'sm' ? 'h-3 w-3' : 'h-4 w-4';
  const current = PRIVACY_LEVELS.find((l) => l.value === value);
  return (
    <span
      className="inline-flex items-center gap-1"
      role={onChange ? 'radiogroup' : 'img'}
      aria-label={`${label ? `${label}: ` : ''}transparency ${current?.label ?? value}`}
      title={`${label ? `${label}: ` : ''}${current?.label} (${current?.light}) – ${current?.description}`}
    >
      <span className="inline-flex items-center gap-0.5 rounded-full border border-gray-300 bg-gray-800 px-1 py-0.5">
        {PRIVACY_LEVELS.map((l) => {
          const active = l.value === value;
          const cls = `${dot} rounded-full border ${active ? COLORS[l.value].on : COLORS[l.value].off} ${active ? '' : 'opacity-40'}`;
          if (!onChange) return <span key={l.value} className={cls} />;
          return (
            <button
              key={l.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${l.label} (${l.light}): ${l.description}`}
              title={`${l.label} (${l.light}): ${l.description}`}
              disabled={disabled}
              onClick={() => onChange(l.value)}
              className={`${cls} cursor-pointer hover:opacity-100 disabled:cursor-not-allowed`}
            />
          );
        })}
      </span>
      {showText && <span className="text-xs text-gray-600">{current?.label}</span>}
    </span>
  );
}
