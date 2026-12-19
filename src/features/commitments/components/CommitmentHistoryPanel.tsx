'use client';

import type { Commitment, CommitmentHistory, CommitmentOutcome, CommitmentRevision } from '../types';
import { track } from '@/lib/telemetry/client';

const OUTCOME_STYLES: Record<CommitmentOutcome, string> = {
  satisfied: 'bg-green-100 text-green-700',
  broken: 'bg-red-100 text-red-700',
  no_data: 'bg-gray-100 text-gray-500',
};

const OUTCOME_DOT: Record<CommitmentOutcome, string> = {
  satisfied: 'bg-green-500',
  broken: 'bg-red-500',
  no_data: 'bg-gray-300',
};

const OUTCOME_LABEL: Record<CommitmentOutcome, string> = {
  satisfied: 'satisfied',
  broken: 'broken',
  no_data: 'no data',
};

function formatValue(c: Commitment, h: CommitmentHistory) {
  if (h.kind === 'time_allocation') {
    const progress = ((h.progress_minutes ?? 0) / 60).toFixed(1).replace(/\.0$/, '');
    const target = h.target_minutes != null ? (h.target_minutes / 60).toFixed(1).replace(/\.0$/, '') : '—';
    return `${progress} / ${target} hr`;
  }
  if (h.metric_value != null) return `${c.metric_name ?? 'metric'} = ${h.metric_value}`;
  return 'no metric';
}

function formatDay(date: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatChangeValue(value: unknown) {
  if (value == null || value === '') return '—';
  if (typeof value === 'string' && value.length > 40) return `${value.slice(0, 37)}…`;
  return String(value);
}

function revisionSummary(rev: CommitmentRevision) {
  const changes = rev.changes as Record<string, { from: unknown; to: unknown }>;
  return Object.entries(changes)
    .map(([field, ch]) => `${field}: ${formatChangeValue(ch.from)} → ${formatChangeValue(ch.to)}`)
    .join(' · ');
}

export function CommitmentHistoryPanel({
  commitment,
  history,
  revisions,
}: {
  commitment: Commitment;
  history: CommitmentHistory[];
  revisions: CommitmentRevision[];
}) {
  const satisfied = history.filter((h) => h.outcome === 'satisfied').length;
  const broken = history.filter((h) => h.outcome === 'broken').length;
  const noData = history.filter((h) => h.outcome === 'no_data').length;

  return (
    <details className="rounded border bg-white/60 p-2 text-sm" onToggle={(e) => { if (e.currentTarget.open) track('commitment.history_view'); }}>
      <summary className="cursor-pointer text-xs text-gray-600">
        History (daily) · {satisfied} satisfied / {broken} broken / {noData} no data
        {revisions.length > 0 ? ` · ${revisions.length} edit(s)` : ''}
      </summary>

      <div className="mt-2 space-y-3">
        {history.length === 0 ? (
          <p className="text-xs text-gray-500">No daily history yet. It fills in as days pass.</p>
        ) : (
          <div className="max-h-72 overflow-auto">
            <ol className="relative ml-2 space-y-2 border-l-2 border-gray-200 pl-4">
              {history.map((h) => (
                <li key={`${h.commitment_id}-${h.date}`} className="relative">
                  <span className={`absolute -left-[21px] top-2 h-2 w-2 rounded-full ring-2 ring-white ${OUTCOME_DOT[h.outcome]}`} />
                  <div className="flex flex-wrap items-center gap-2 rounded border bg-white px-2 py-1">
                    <span className="w-24 shrink-0 text-xs text-gray-500">{formatDay(h.date)}</span>
                    <span className="flex-1 min-w-[120px] text-xs">{formatValue(commitment, h)}</span>
                    <span className={`rounded px-2 py-0.5 text-xs ${OUTCOME_STYLES[h.outcome]}`}>{OUTCOME_LABEL[h.outcome]}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
        {commitment.type === 'objective' && (
          <p className="text-[11px] text-gray-400">Values carry forward from the last observation until a new one is logged.</p>
        )}

        {revisions.length > 0 && (
          <div className="border-t pt-2">
            <p className="text-xs font-medium text-gray-600">Edits</p>
            <ul className="mt-1 space-y-1">
              {revisions.slice(0, 10).map((rev) => (
                <li key={rev.id} className="text-xs text-gray-500">
                  <span className="text-gray-400">{new Date(rev.changed_at).toLocaleString()}</span> · {revisionSummary(rev)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
