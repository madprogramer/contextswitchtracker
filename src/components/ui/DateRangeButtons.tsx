'use client';

import type { DateRange } from '@/lib/utils/date';

const OPTIONS: { value: DateRange; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This week' },
  { value: 'lifetime', label: 'Lifetime' },
];

export function DateRangeButtons({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  return (
    <div className="flex gap-2 flex-wrap">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded px-3 py-1 text-sm border ${
            value === o.value ? 'bg-black text-white' : 'bg-white text-black'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
