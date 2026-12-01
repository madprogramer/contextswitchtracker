'use client';

import { useMemo, useState } from 'react';
import { useMetrics } from '../hooks/useMetrics';
import type { Metric } from '../types';

const W = 720;
const H = 280;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 40;

function formatTick(ts: number, spanMs: number): string {
  const d = new Date(ts);
  if (spanMs < 2 * 24 * 60 * 60 * 1000) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (spanMs < 90 * 24 * 60 * 60 * 1000) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { month: 'short', year: '2-digit' });
}

function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) return [min];
  const span = max - min;
  const step = span / count;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) ticks.push(min + step * i);
  return ticks;
}

export function MetricsView() {
  const { metrics, names, loading, renameMetric } = useMetrics();
  const [selected, setSelected] = useState<string>('');
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  const active = selected || (names.length ? names[0] : '');
  const series = useMemo(
    () => metrics.filter((m) => m.name === active && m.value != null).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)),
    [metrics, active],
  );

  const chart = useMemo(() => {
    if (series.length === 0) return null;
    const values = series.map((m) => m.value as number);
    let yMin = Math.min(...values);
    let yMax = Math.max(...values);
    if (yMin === yMax) { yMin -= 1; yMax += 1; }
    const yPad = (yMax - yMin) * 0.1 || 1;
    yMin -= yPad;
    yMax += yPad;

    const times = series.map((m) => new Date(m.recorded_at).getTime());
    let tMin = Math.min(...times);
    let tMax = Math.max(...times);
    if (tMin === tMax) { tMin -= 3600_000; tMax += 3600_000; }
    const spanMs = tMax - tMin;

    const xFor = (t: number) => PAD_L + ((t - tMin) / (tMax - tMin)) * (W - PAD_L - PAD_R);
    const yFor = (v: number) => H - PAD_B - ((v - yMin) / (yMax - yMin)) * (H - PAD_T - PAD_B);

    const points = series.map((m) => {
      const t = new Date(m.recorded_at).getTime();
      return { x: xFor(t), y: yFor(m.value as number), m, t };
    });
    const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const yTicks = niceTicks(yMin, yMax, 4);
    const xTickCount = Math.min(5, Math.max(2, series.length));
    const xTicks = niceTicks(tMin, tMax, xTickCount);

    return { points, pathD, yTicks, xTicks, yMin, yMax, tMin, tMax, spanMs, xFor, yFor };
  }, [series]);

  if (loading) return <p>Loading…</p>;



  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Metrics</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={active}
            onChange={(e) => { setSelected(e.target.value); setRenaming(false); }}
            className="rounded border px-2 py-1 text-sm"
          >
            {names.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          {active && !renaming && (
            <button type="button" className="text-xs underline" onClick={() => { setRenameValue(active); setRenaming(true); }}>Rename</button>
          )}
          {active && renaming && (
            <>
              <input className="rounded border px-2 py-1 text-sm w-32" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} />
              <button type="button" className="text-xs underline" onClick={async () => { await renameMetric(active, renameValue); setSelected(renameValue.trim() || active); setRenaming(false); }}>Save</button>
              <button type="button" className="text-xs underline text-gray-500" onClick={() => setRenaming(false)}>Cancel</button>
            </>
          )}
        </div>
      </div>

      {names.length === 0 ? (
        <p className="text-gray-500">No metrics logged yet. Add one from the Feed view.</p>
      ) : !chart ? (
        <p className="text-gray-500">No numeric values for &quot;{active}&quot;.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <svg width={W} height={H} className="border rounded bg-white">
              {/* gridlines + y labels */}
              {chart.yTicks.map((v, i) => {
                const y = chart.yFor(v);
                return (
                  <g key={i}>
                    <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="#e5e7eb" strokeDasharray="3 3" />
                    <text x={PAD_L - 6} y={y + 3} fontSize="10" fill="gray" textAnchor="end">
                      {v.toFixed(Math.abs(v) < 10 ? 1 : 0)}
                    </text>
                  </g>
                );
              })}
              {/* x labels */}
              {chart.xTicks.map((t, i) => {
                const x = chart.xFor(t);
                return (
                  <g key={i}>
                    <line x1={x} y1={PAD_T} x2={x} y2={H - PAD_B} stroke="#f3f4f6" />
                    <text x={x} y={H - PAD_B + 16} fontSize="10" fill="gray" textAnchor="middle">
                      {formatTick(t, chart.spanMs)}
                    </text>
                  </g>
                );
              })}
              {/* axis */}
              <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={H - PAD_B} stroke="#9ca3af" />
              <line x1={PAD_L} y1={H - PAD_B} x2={W - PAD_R} y2={H - PAD_B} stroke="#9ca3af" />
              {/* line */}
              <path d={chart.pathD} fill="none" stroke="rgb(79,70,229)" strokeWidth={2} />
              {/* points */}
              {chart.points.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.y} r={4} fill="rgb(79,70,229)" />
                  <title>{`${new Date(p.m.recorded_at).toLocaleString()}: ${p.m.value}`}</title>
                </g>
              ))}

            </svg>
          </div>
          <p className="text-xs text-gray-500">
            {series.length} data point(s) for &quot;{active}&quot;. X-axis is time.
          </p>
          <ul className="space-y-1 text-sm">
            {[...series].reverse().map((m: Metric) => (
              <li key={m.id} className="flex gap-2">
                <span className="text-xs text-gray-500">{new Date(m.recorded_at).toLocaleString()}</span>
                <span className="font-medium">{m.value}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
