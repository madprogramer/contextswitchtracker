'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { computeTaskHistory, daysFromEarliest, lastNDays, type TaskHistoryInput, type TaskOutcomeInput } from '../taskHistory';
import { summarizeCapacity } from '../taskOutcomes';

type Span = '14d' | '30d' | '90d' | 'all';

const SPANS: { key: Span; label: string }[] = [
  { key: '14d', label: '14 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'all', label: 'All' },
];

const W = 720;
const H = 220;
const PAD_L = 40;
const PAD_R = 12;
const PAD_T = 14;
const PAD_B = 28;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

export function TaskHistoryChart({ tasks, outcomes }: { tasks: TaskHistoryInput[]; outcomes?: TaskOutcomeInput[] }) {
  const [span, setSpan] = useState<Span>('all');

  const points = useMemo(() => {
    const keys = span === 'all' ? daysFromEarliest(tasks) : lastNDays(Number(span.replace('d', '')), new Date());
    return computeTaskHistory(tasks, keys, outcomes);
  }, [tasks, span, outcomes]);
  const capacity = useMemo(() => summarizeCapacity(outcomes ?? []), [outcomes]);

  if (points.length === 0) return null;

  const n = points.length;
  const maxY = Math.max(1, ...points.map((p) => Math.max(p.outstanding, p.closed)));
  const y = (v: number) => PAD_T + PLOT_H - (v / maxY) * PLOT_H;
  const lineX = (i: number) => PAD_L + (n === 1 ? PLOT_W / 2 : (i / (n - 1)) * PLOT_W);
  const slot = PLOT_W / n;
  const barW = Math.max(2, Math.min(28, slot * 0.7));
  const barX = (i: number) => PAD_L + i * slot + (slot - barW) / 2;

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${lineX(i).toFixed(1)},${y(p.outstanding).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${lineX(n - 1).toFixed(1)},${PAD_T + PLOT_H} L${lineX(0).toFixed(1)},${PAD_T + PLOT_H} Z`;

  const latest = points[n - 1];
  const rangeClosedSuccess = points.reduce((s, p) => s + p.closedSuccess, 0);
  const rangeClosedFailed = points.reduce((s, p) => s + p.closedFailed, 0);
  const rangeClosed = rangeClosedSuccess + rangeClosedFailed;
  const rangeCreated = points.reduce((s, p) => s + p.created, 0);
  const labelStep = Math.max(1, Math.ceil(n / 8));
  const ticks = Array.from(new Set([0, Math.round(maxY / 2), maxY])).sort((a, b) => a - b);

  return (
    <section id="history" className="rounded border p-3 space-y-2 scroll-mt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">Task history</h2>
          <p className="text-xs text-gray-500">
            Outstanding (open) tasks per local day and closes that day, split into successful completions and failed/cancelled tasks.
            Closes come from durable outcome records, so they survive re-opens and archive.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <Link href="/outcomes" className="rounded border px-2 py-1 underline" title="Durable outcomes, capacity and archived/converted tasks">
            Outcomes &amp; capacity →
          </Link>
          {SPANS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSpan(s.key)}
              className={`rounded border px-2 py-1 ${span === s.key ? 'bg-black text-white' : 'bg-white'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span>
          Outstanding today: <b>{latest.outstanding}</b>
        </span>
        <span>
          Closed today: <b>{latest.closed}</b>{' '}
          <span className="text-xs text-gray-500">
            (<span className="text-emerald-700">{latest.closedSuccess} success</span>
            {' · '}
            <span className="text-red-700">{latest.closedFailed} failed</span>)
          </span>
        </span>
        <span className="text-gray-500">
          In range: {rangeClosedSuccess} succeeded · {rangeClosedFailed} failed · {rangeClosed} closed · {rangeCreated} created
        </span>
        {capacity.total > 0 && (
          <span className="text-gray-500">
            Durable capacity: {capacity.success}/{capacity.total} succeeded
            {capacity.successRate != null ? ` (${Math.round(capacity.successRate * 100)}%)` : ''}
            {' · '}last 30 days: {capacity.recentSuccess} success / {capacity.recentFailed} failed
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full min-w-[520px]" role="img" aria-label="Outstanding tasks and successful and failed closes per day">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD_L} x2={W - PAD_R} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth={1} />
              <text x={PAD_L - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="#6b7280">
                {t}
              </text>
            </g>
          ))}

          {points.map((p, i) => {
            const successH = PAD_T + PLOT_H - y(p.closedSuccess);
            const failedH = PAD_T + PLOT_H - y(p.closedSuccess + p.closedFailed);
            const failedTop = PAD_T + PLOT_H - failedH;
            return (
              <g key={`bar-${p.date}`}>
                {successH > 0 && (
                  <rect x={barX(i)} y={y(p.closedSuccess)} width={barW} height={successH} fill="#10b981" opacity={0.75} rx={1} />
                )}
                {failedH > 0 && (
                  <rect x={barX(i)} y={failedTop} width={barW} height={failedH - successH} fill="#ef4444" opacity={0.8} rx={1} />
                )}
              </g>
            );
          })}

          <path d={areaPath} fill="rgba(79, 70, 229, 0.10)" />
          <path d={linePath} fill="none" stroke="#4f46e5" strokeWidth={2} />
          {n <= 90 &&
            points.map((p, i) => (
              <circle key={`dot-${p.date}`} cx={lineX(i)} cy={y(p.outstanding)} r={n > 31 ? 1.4 : 2.4} fill="#4f46e5" />
            ))}

          {points.map((p, i) =>
            i % labelStep === 0 || i === n - 1 ? (
              <text key={`x-${p.date}`} x={PAD_L + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize={10} fill="#6b7280">
                {p.date.slice(5)}
              </text>
            ) : null,
          )}

          {points.map((p, i) => (
            <rect key={`hit-${p.date}`} x={PAD_L + i * slot} y={PAD_T} width={slot} height={PLOT_H} fill="transparent">
              <title>
                {p.date}: {p.outstanding} outstanding · {p.closedSuccess} succeeded · {p.closedFailed} failed · {p.created} created
              </title>
            </rect>
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm bg-indigo-600" /> Outstanding at end of day
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm bg-emerald-500" /> Closed: success (completed)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm bg-red-500" /> Closed: failed (cancelled)
        </span>
        <span className="text-gray-400">Durable outcomes survive re-opens/archive; hard-deleting a task removes its outcome history. Outstanding is retrospective from current task rows.</span>
      </div>
    </section>
  );
}
