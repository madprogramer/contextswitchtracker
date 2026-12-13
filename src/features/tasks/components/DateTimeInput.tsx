'use client';

import type { DateTimeField } from '../scheduleFields';

/** Date + optional time. Leaving the time empty makes the value date-only (all-day). */
export function DateTimeInput({ label, value, onChange }: {
  label: string;
  value: DateTimeField;
  onChange: (v: DateTimeField) => void;
}) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-500">
      {label}
      <input
        type="date"
        className="rounded border px-2 py-1 text-sm"
        value={value.date}
        onChange={(e) => onChange({ date: e.target.value, time: e.target.value ? value.time : '' })}
        aria-label={`${label} date`}
      />
      <input
        type="time"
        className="rounded border px-2 py-1 text-sm disabled:opacity-40"
        value={value.time}
        disabled={!value.date}
        onChange={(e) => onChange({ ...value, time: e.target.value })}
        aria-label={`${label} time (optional)`}
        title="Optional: leave empty for all day"
      />
      {value.date && (
        <button type="button" className="underline" onClick={() => onChange({ date: '', time: '' })} aria-label={`Clear ${label}`}>
          ×
        </button>
      )}
    </span>
  );
}
