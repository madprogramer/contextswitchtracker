'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatStamp, toLocalDateString } from '@/lib/utils/date';
import { downloadTextFile, toExcelCSV } from '@/lib/utils/csv';
import { useMetrics } from '../hooks/useMetrics';
import { useMetricDefinitions } from '@/features/metrics/hooks/useMetricDefinitions';
import type { Metric } from '../types';

const W = 720;
const H = 280;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 40;

type Range = '7d' | '30d' | '90d' | 'all';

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

function linearRegression(points: { t: number; v: number }[]) {
  const n = points.length;
  if (n < 2) return null;
  const t0 = points[0].t;
  const xs = points.map((p) => (p.t - t0) / 86400000); // days
  const ys = points.map((p) => p.v);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  if (den === 0) return null;
  const slopePerDay = num / den;
  const intercept = my - slopePerDay * mx;
  return { slopePerDay, intercept, t0 };
}

export function MetricsView() {
  const supabase = createClient();
  const { metrics, names, loading, renameMetric } = useMetrics();
  const { definitions, categories, createDefinition, updateDefinition, reload: reloadDefs } = useMetricDefinitions();
  const [selected, setSelected] = useState<string>('');
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [range, setRange] = useState<Range>('30d');
  const [showTrend, setShowTrend] = useState(false);
  const [showAvg, setShowAvg] = useState(true);
  const [now, setNow] = useState<number>(0);
  const [manage, setManage] = useState(false);
  const [newDefName, setNewDefName] = useState('');
  const [newDefCategory, setNewDefCategory] = useState('');

  const active = selected || (names.length ? names[0] : '');

  const defByLower = useMemo(() => {
    const m: Record<string, { category: string | null; name: string }> = {};
    for (const d of definitions) m[d.name.trim().toLowerCase()] = d;
    return m;
  }, [definitions]);

  const activeDef = defByLower[active.trim().toLowerCase()];

  const groupedNames = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const n of names) {
      const cat = defByLower[n.trim().toLowerCase()]?.category?.trim() || 'Uncategorized';
      (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(n);
    }
    // stable order: categorized first, Uncategorized last
    return Array.from(groups.entries()).sort((a, b) => {
      if (a[0] === 'Uncategorized') return 1;
      if (b[0] === 'Uncategorized') return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [names, defByLower]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync cutoff to current time when range/metric changes
    setNow(Date.now());
  }, [range, active]);
  const seriesAll = useMemo(
    () => metrics.filter((m) => m.name === active && m.value != null).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)),
    [metrics, active],
  );

  const series = useMemo(() => {
    if (range === 'all') return seriesAll;
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const cutoff = (now || 0) - days * 86400000;
    if (!now) return seriesAll;
    return seriesAll.filter((m) => new Date(m.recorded_at).getTime() >= cutoff);
  }, [seriesAll, range, now]);

  const stats = useMemo(() => {
    if (series.length === 0) return null;
    const vals = series.map((m) => m.value as number);
    const latest = vals[vals.length - 1];
    const prev = vals.length > 1 ? vals[vals.length - 2] : null;
    const delta = prev != null ? latest - prev : null;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const last7 = vals.slice(-7);
    const avg7 = last7.reduce((a, b) => a + b, 0) / last7.length;
    return { latest, prev, delta, min, max, avg7, count: vals.length };
  }, [series]);

  const chart = useMemo(() => {
    if (series.length === 0) return null;
    const values = series.map((m) => m.value as number);
    let yMin = Math.min(...values);
    let yMax = Math.max(...values);
    if (yMin === yMax) {
      yMin -= 1;
      yMax += 1;
    }
    const yPad = (yMax - yMin) * 0.1 || 1;
    yMin -= yPad;
    yMax += yPad;

    const times = series.map((m) => new Date(m.recorded_at).getTime());
    let tMin = Math.min(...times);
    let tMax = Math.max(...times);

    const reg = linearRegression(series.map((m) => ({ t: new Date(m.recorded_at).getTime(), v: m.value as number })));
    if (showTrend && reg && series.length >= 3) {
      const extendMs = Math.max((tMax - tMin) * 0.2, 3 * 86400000);
      const tMaxExt = tMax + extendMs;
      const vAt = (t: number) => reg.intercept + reg.slopePerDay * ((t - reg.t0) / 86400000);
      yMin = Math.min(yMin, vAt(tMin), vAt(tMaxExt));
      yMax = Math.max(yMax, vAt(tMin), vAt(tMaxExt));
      tMax = tMaxExt;
    }

    if (tMin === tMax) {
      tMin -= 3600_000;
      tMax += 3600_000;
    }
    const spanMs = tMax - tMin;

    const xFor = (t: number) => PAD_L + ((t - tMin) / (tMax - tMin)) * (W - PAD_L - PAD_R);
    const yFor = (v: number) => H - PAD_B - ((v - yMin) / (yMax - yMin)) * (H - PAD_T - PAD_B);

    const points = series.map((m) => {
      const t = new Date(m.recorded_at).getTime();
      return { x: xFor(t), y: yFor(m.value as number), m, t };
    });
    const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    let avgPath = '';
    if (showAvg && series.length >= 2) {
      const avgPts: { x: number; y: number }[] = [];
      for (let i = 0; i < series.length; i++) {
        const start = Math.max(0, i - 6);
        const win = values.slice(start, i + 1);
        const avg = win.reduce((a, b) => a + b, 0) / win.length;
        avgPts.push({ x: xFor(times[i]), y: yFor(avg) });
      }
      avgPath = avgPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    }

    let trendLine: { x1: number; y1: number; x2: number; y2: number; next7: number; next30: number; slopePerDay: number } | null = null;
    if (showTrend && reg && series.length >= 3) {
      const vAt = (t: number) => reg.intercept + reg.slopePerDay * ((t - reg.t0) / 86400000);
      const lastT = times[times.length - 1];
      trendLine = {
        x1: xFor(tMin),
        y1: yFor(vAt(tMin)),
        x2: xFor(tMax),
        y2: yFor(vAt(tMax)),
        next7: vAt(lastT + 7 * 86400000),
        next30: vAt(lastT + 30 * 86400000),
        slopePerDay: reg.slopePerDay,
      };
    }

    const yTicks = niceTicks(yMin, yMax, 4);
    const xTickCount = Math.min(5, Math.max(2, series.length));
    const xTicks = niceTicks(tMin, tMax, xTickCount);

    return { points, pathD, avgPath, trendLine, yTicks, xTicks, spanMs, xFor, yFor };
  }, [series, showTrend, showAvg]);

  /** Fetches every observation (the view itself only loads the latest 500). */
  async function fetchAllMetrics(): Promise<Metric[]> {
    const { data } = await supabase
      .from('metrics')
      .select('*')
      .order('recorded_at', { ascending: true })
      .limit(50000);
    return (data ?? []) as Metric[];
  }

  async function exportMetricCsv(name: string) {
    const all = await fetchAllMetrics();
    const rows = all
      .filter((m) => m.name === name && m.value != null)
      .map((m) => [formatStamp(m.recorded_at), m.value as number]);
    downloadTextFile(
      `metrics-${name.replace(/[^\w.-]+/g, '-')}.csv`,
      toExcelCSV([['date', name], ...rows]),
    );
  }

  async function exportAllMetricsCsv() {
    const all = await fetchAllMetrics();
    // One row per local day, one column per metric: the last value logged that day wins.
    const byDay = new Map<string, Record<string, number>>();
    const metricNames: string[] = [];
    for (const m of all) {
      if (m.value == null) continue;
      if (!metricNames.includes(m.name)) metricNames.push(m.name);
      const date = toLocalDateString(new Date(m.recorded_at));
      const row = byDay.get(date) ?? {};
      row[m.name] = m.value;
      byDay.set(date, row);
    }
    const dates = Array.from(byDay.keys()).sort();
    const header = ['date', ...metricNames];
    const rows = dates.map((date) => {
      const row = byDay.get(date) ?? {};
      return [date, ...metricNames.map((n) => row[n] ?? '')];
    });
    downloadTextFile('metrics-by-day.csv', toExcelCSV([header, ...rows]));
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold">Metrics</h1>
          <p className="text-xs text-gray-500">Recent-first names. Default shows most recently logged metric.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={active}
            onChange={(e) => {
              setSelected(e.target.value);
              setRenaming(false);
            }}
            className="rounded border px-2 py-1 text-sm"
          >
            {groupedNames.length <= 1 ? names.map((n) => <option key={n} value={n}>{n}</option>) : groupedNames.map(([cat, items]) => (
              <optgroup key={cat} label={cat}>
                {items.map((n) => <option key={n} value={n}>{n}</option>)}
              </optgroup>
            ))}
          </select>
          {activeDef?.category && <span className="text-xs rounded bg-gray-100 px-2 py-1 text-gray-600">{activeDef.category}</span>}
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

      <details className="rounded border p-3 bg-white">
        <summary className="cursor-pointer text-sm font-medium">Manage metric definitions (rename / taxonomy)</summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <input className="rounded border px-2 py-1 text-sm" placeholder="New metric name" value={newDefName} onChange={(e) => setNewDefName(e.target.value)} />
            <input className="rounded border px-2 py-1 text-sm" placeholder="Category (optional)" list="metric-def-categories" value={newDefCategory} onChange={(e) => setNewDefCategory(e.target.value)} />
            <datalist id="metric-def-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            <button type="button" className="rounded border px-2 py-1 text-sm" onClick={async () => { if (!newDefName.trim()) return; await createDefinition(newDefName, newDefCategory || null); setNewDefName(''); setNewDefCategory(''); void reloadDefs(); }}>Add</button>
            <button type="button" className="text-xs underline ml-auto" onClick={() => setManage((v) => !v)}>{manage ? 'Done editing' : 'Edit definitions'}</button>
          </div>
          {definitions.length === 0 ? <p className="text-xs text-gray-500">No definitions yet. They are created automatically when you log metrics, or add one here.</p> : (
            <div className="space-y-2">
              {(() => {
                const groups = new Map<string, typeof definitions>();
                for (const d of definitions) {
                  const cat = d.category?.trim() || 'Uncategorized';
                  (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(d);
                }
                return Array.from(groups.entries()).map(([cat, items]) => (
                  <div key={cat} className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-500 w-28 shrink-0">{cat}</span>
                    {items.map((d) => manage ? (
                      <div key={d.id} className="flex items-center gap-1 text-xs border rounded px-2 py-1 bg-gray-50">
                        <input className="w-28 rounded border px-1 py-0.5 text-xs" defaultValue={d.name} onBlur={async (e) => { const name = e.target.value.trim(); if (name && name !== d.name) { await updateDefinition(d.id, { name }); await renameMetric(d.name, name); void reloadDefs(); } }} />
                        <input className="w-24 rounded border px-1 py-0.5 text-xs" placeholder="category" defaultValue={d.category ?? ''} onBlur={async (e) => { const catVal = e.target.value.trim() || null; if (catVal !== (d.category ?? null)) { await updateDefinition(d.id, { category: catVal }); void reloadDefs(); } }} />
                      </div>
                    ) : (
                      <span key={d.id} className="rounded border px-2 py-1 text-xs bg-white">{d.name}</span>
                    ))}
                  </div>
                ));
              })()}
            </div>
          )}
          <p className="text-xs text-gray-400">Renaming a definition also renames logged metric values. Categories provide a lightweight taxonomy (like tags).</p>
        </div>
      </details>

      {names.length === 0 ? (
        <p className="text-gray-500">No metrics logged yet. Add one from the Feed view.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-gray-500">Range:</span>
            {(['7d', '30d', '90d', 'all'] as Range[]).map((r) => (
              <button key={r} type="button" onClick={() => setRange(r)} className={`rounded px-2 py-1 border text-xs ${range === r ? 'bg-black text-white' : 'bg-white'}`}>
                {r === 'all' ? 'All' : r}
              </button>
            ))}
            <label className="ml-2 flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={showAvg} onChange={(e) => setShowAvg(e.target.checked)} />7-pt avg</label>
            <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={showTrend} onChange={(e) => setShowTrend(e.target.checked)} />Trend/forecast</label>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded border px-2 py-1 text-xs bg-white"
                onClick={() => void exportMetricCsv(active)}
                title="Two columns: date, value"
              >
                Export CSV (date, value)
              </button>
              <button
                type="button"
                className="rounded border px-2 py-1 text-xs bg-white"
                onClick={() => void exportAllMetricsCsv()}
                title="One row per day, one column per metric"
              >
                Export CSV (all metrics by day)
              </button>
            </div>
          </div>

          {stats && (
            <div className="flex flex-wrap gap-3 text-sm">
              <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">Latest</div><div className="font-semibold">{stats.latest}</div></div>
              <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">Delta</div><div className={`font-semibold ${stats.delta == null ? '' : stats.delta > 0 ? 'text-green-700' : stats.delta < 0 ? 'text-red-700' : ''}`}>{stats.delta == null ? '—' : `${stats.delta > 0 ? '+' : ''}${Number(stats.delta.toFixed(3))}`}</div></div>
              <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">7-pt avg</div><div className="font-semibold">{Number(stats.avg7.toFixed(3))}</div></div>
              <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">Min / Max</div><div className="font-semibold">{stats.min} / {stats.max}</div></div>
              <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">Points</div><div className="font-semibold">{stats.count}</div></div>
              {series.length > 0 && <div className="rounded border px-3 py-2 bg-white"><div className="text-xs text-gray-500">Last updated</div><div className="font-semibold text-xs">{new Date(series[series.length - 1].recorded_at).toLocaleString()}</div></div>}
            </div>
          )}

          {!chart ? (
            <p className="text-gray-500">No numeric values for &quot;{active}&quot; in this range.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <svg width={W} height={H} className="border rounded bg-white">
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
                  <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={H - PAD_B} stroke="#9ca3af" />
                  <line x1={PAD_L} y1={H - PAD_B} x2={W - PAD_R} y2={H - PAD_B} stroke="#9ca3af" />
                  {chart.avgPath && <path d={chart.avgPath} fill="none" stroke="#10b981" strokeWidth={1.5} strokeDasharray="4 2" />}
                  {chart.trendLine && <line x1={chart.trendLine.x1} y1={chart.trendLine.y1} x2={chart.trendLine.x2} y2={chart.trendLine.y2} stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="6 3" />}
                  <path d={chart.pathD} fill="none" stroke="rgb(79,70,229)" strokeWidth={2} />
                  {chart.points.map((p, i) => (
                    <g key={i}>
                      <circle cx={p.x} cy={p.y} r={4} fill="rgb(79,70,229)" />
                      <title>{`${new Date(p.m.recorded_at).toLocaleString()}: ${p.m.value}`}</title>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="text-xs text-gray-500 space-y-1">
                <p>{series.length} point(s) for &quot;{active}&quot;. X-axis is time. {showAvg ? 'Green dashed = 7-point moving average. ' : ''}{showTrend ? 'Orange dashed = linear trend/forecast (rough, not a guarantee).' : ''}</p>
                {chart.trendLine && (
                  <p>Forecast (linear, rough): ~{Number(chart.trendLine.next7.toFixed(2))} in 7 days, ~{Number(chart.trendLine.next30.toFixed(2))} in 30 days (slope {Number(chart.trendLine.slopePerDay.toFixed(3))}/day). Needs enough stable data.</p>
                )}
              </div>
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
        </>
      )}
    </div>
  );
}
