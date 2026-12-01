'use client';

import { useState } from 'react';
import { useMetrics } from '../hooks/useMetrics';

export function MetricsView() {
  const { metrics, names, loading } = useMetrics();
  const [selected, setSelected] = useState<string>('');

  if (loading) return <p>Loading…</p>;

  const active = selected || (names.length ? names[0] : '');
  const series = metrics.filter((m) => m.name === active);

  // SVG dimensions
  const W = 600;
  const H = 240;
  const pad = 32;
  const values = series.map((m) => m.value ?? 0);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const range = max - min || 1;

  const points = series.map((m, i) => {
    const x = pad + (i / Math.max(1, series.length - 1)) * (W - 2 * pad);
    const y = H - pad - (( (m.value ?? 0) - min) / range) * (H - 2 * pad);
    return { x, y, m };
  });

  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Metrics</h1>
        <select
          value={active}
          onChange={(e) => setSelected(e.target.value)}
          className="rounded border px-2 py-1 text-sm"
        >
          {names.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </div>

      {names.length === 0 ? (
        <p className="text-gray-500">No metrics logged yet.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <svg width={W} height={H} className="border rounded bg-white">
              {/* y-axis labels */}
              <text x={4} y={pad} fontSize="10" fill="gray">{max}</text>
              <text x={4} y={H - pad} fontSize="10" fill="gray">{min}</text>
              {/* line */}
              <path d={pathD} fill="none" stroke="rgb(79,70,229)" strokeWidth={2} />
              {/* points */}
              {points.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={3} fill="rgb(79,70,229)" />
              ))}
            </svg>
          </div>
          <p className="text-xs text-gray-500">
            {series.length} data point(s) for &quot;{active}&quot;.
          </p>
          <ul className="space-y-1 text-sm">
            {series.map((m) => (
              <li key={m.id} className="flex gap-2">
                <span className="text-xs text-gray-500">{new Date(m.recorded_at).toLocaleString()}</span>
                <span className="font-medium">{m.value} {m.unit ?? ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
