'use client';

/* eslint-disable react-hooks/set-state-in-effect */
import { useEffect, useState } from 'react';
import { isCustomRange, toLocalDateString, type DateRange, type DateRangePreset } from '@/lib/utils/date';

const OPTIONS: { value: DateRangePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'lifetime', label: 'Lifetime' },
];

export function DateRangeButtons({
  value,
  onChange,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
}) {
  const custom = isCustomRange(value);
  const [from, setFrom] = useState(custom ? value.from : toLocalDateString(new Date()));
  const [to, setTo] = useState(custom ? value.to : toLocalDateString(new Date()));

  useEffect(() => {
    if (isCustomRange(value)) {
      setFrom(value.from);
      setTo(value.to);
    }
  }, [value]);

  function applyCustom(nextFrom: string, nextTo: string) {
    setFrom(nextFrom);
    setTo(nextTo);
    if (nextFrom && nextTo) onChange({ from: nextFrom, to: nextTo });
  }

  return (
    <div className="flex gap-2 flex-wrap items-center">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded px-3 py-1 text-sm border ${
            !custom && value === o.value ? 'bg-black text-white' : 'bg-white text-black'
          }`}
        >
          {o.label}
        </button>
      ))}
      <button
        type="button"
        onClick={() => applyCustom(from, to)}
        className={`rounded px-3 py-1 text-sm border ${custom ? 'bg-black text-white' : 'bg-white text-black'}`}
      >
        Custom
      </button>
      {custom && (
        <>
          <input type="date" value={from} onChange={(e) => applyCustom(e.target.value, to)} className="rounded border px-2 py-1 text-sm" />
          <span className="text-sm text-gray-500">to</span>
          <input type="date" value={to} onChange={(e) => applyCustom(from, e.target.value)} className="rounded border px-2 py-1 text-sm" />
        </>
      )}
    </div>
  );
}
