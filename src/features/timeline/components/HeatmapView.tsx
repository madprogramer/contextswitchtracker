'use client';

import { useState } from 'react';
import { DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useHeatmap } from '../hooks/useHeatmap';

export function HeatmapView() {
  const [range, setRange] = useState<DateRange>('today');
  const { buckets, rows, maxCount, loading } = useHeatmap(range);

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline Heatmap</h1>
        <DateRangeButtons value={range} onChange={setRange} />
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
                  {row.counts.map((c, i) => {
                    const alpha = maxCount > 0 && c > 0 ? Math.max(0.15, c / maxCount) : 0;
                    const style = c > 0
                      ? { backgroundColor: `rgba(79, 70, 229, ${alpha})`, color: alpha > 0.5 ? 'white' : 'black' }
                      : undefined;
                    return (
                      <td key={i} className="px-1 py-1 text-center border border-gray-100" style={style}>
                        {c > 0 ? c : ''}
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
        Rows = tags (untagged grouped). Columns = time buckets. Color intensity = event count.
      </p>
    </div>
  );
}
