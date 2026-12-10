'use client';

import type { Commitment, CommitmentHistory, CommitmentOutcome, CommitmentRevision } from '../types';

const OUTCOME_STYLES: Record<CommitmentOutcome, string> = {
  satisfied: 'bg-green-100 text-green-700',
  broken: 'bg-red-100 text-red-700',
  no_data: 'bg-gray-100 text-gray-500',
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
  const recent = history.slice(0, 30);

  return (
    <details className="rounded border bg-white/60 p-2 text-sm">
      <summary className="cursor-pointer text-xs text-gray-600">
        History (daily) · {satisfied} satisfied / {broken} broken / {noData} no data
        {revisions.length > 0 ? ` · ${revisions.length} edit(s)` : ''}
      </summary>

      <div className="mt-2 space-y-3">
        <ul className="space-y-1">
          {recent.map((h) => (
            <li key={`${h.commitment_id}-${h.date}`} className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-xs text-gray-500">{h.date}</span>
              <span className="flex-1 min-w-[120px] text-xs">{formatValue(commitment, h)}</span>
              <span className={`rounded px-2 py-0.5 text-xs ${OUTCOME_STYLES[h.outcome]}`}>{OUTCOME_LABEL[h.outcome]}</span>
            </li>
          ))}
          {recent.length === 0 && <li className="text-xs text-gray-500">No daily history yet. It fills in as days pass.</li>}
        </ul>
        {history.length > recent.length && <p className="text-xs text-gray-400">Showing latest {recent.length} of {history.length} days.</p>}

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
