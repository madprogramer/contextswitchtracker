'use client';

import { useState } from 'react';
import { DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { track } from '@/lib/telemetry/client';
import { useHeatmap } from '../hooks/useHeatmap';

type Measure = 'events' | 'chars';

function formatChars(n: number): string {
  if (n >= 10000) return `${Math.round(n / 100) / 10}k`;
  return String(n);
}

export function HeatmapView() {
  const [range, setRange] = useState<DateRange>('today');
  const [measure, setMeasure] = useState<Measure>('events');
  const { buckets, rows, maxCount, maxChars, loading } = useHeatmap(range);

  if (loading) return <p>Loading…</p>;

  const max = measure === 'events' ? maxCount : maxChars;
  const unit = measure === 'events' ? 'event count' : 'characters entered';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline Heatmap</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-500">Measure:</span>
        <button
          type="button"
          className={`rounded border px-2 py-1 ${measure === 'events' ? 'bg-black text-white' : 'bg-white'}`}
          onClick={() => setMeasure('events')}
        >
          Events
        </button>
        <button
          type="button"
          className={`rounded border px-2 py-1 ${measure === 'chars' ? 'bg-black text-white' : 'bg-white'}`}
          onClick={() => {
            if (measure !== 'chars') track('timeline.heatmap.chars');
            setMeasure('chars');
          }}
        >
          Characters
        </button>
        <span className="text-xs text-gray-500">Characters = title + notes length per event (density proxy).</span>
      </div>

      {rows.length === 0 ? (
        <p className="text-gray-500">No events in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 bg-white px-2 py-1 text-left">tag</th>
                {buckets.map((b, i) => (
                  <th key={i} className="px-1 py-1 font-normal text-gray-500">{b.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.tag}>
                  <td className="sticky left-0 bg-white px-2 py-1 font-medium whitespace-nowrap">{row.tag}</td>
                  {(measure === 'events' ? row.counts : row.chars).map((c, i) => {
                    const alpha = max > 0 && c > 0 ? Math.max(0.15, c / max) : 0;
                    const style = c > 0
                      ? { backgroundColor: `rgba(79, 70, 229, ${alpha})`, color: alpha > 0.5 ? 'white' : 'black' }
                      : undefined;
                    return (
                      <td key={i} className="px-1 py-1 text-center border border-gray-100" style={style}>
                        {c > 0 ? (measure === 'chars' ? formatChars(c) : c) : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500">
        Rows = tags (untagged grouped). Columns = time buckets. Color intensity = {unit}.
      </p>
    </div>
  );
}
