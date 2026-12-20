'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useExportToken } from '../hooks/useExportToken';
import { TelemetrySettings } from '@/features/telemetry/components/TelemetrySettings';
import { AttachmentUsageCard } from '@/features/attachments/components/AttachmentUsageCard';
import { track } from '@/lib/telemetry/client';
import { usePageView } from '@/features/telemetry/usePageView';

const DATASETS = [
  { key: 'goals', label: 'Goals (daily, with status + carry-over)' },
  { key: 'events', label: 'Events (timeline, notes, tags via event_tags)' },
  { key: 'interruptions', label: 'Interruptions' },
  { key: 'metrics', label: 'Metrics (numeric observations)' },
  { key: 'tasks', label: 'Tasks (+ source_event_id)' },
  { key: 'tags', label: 'Tags and categories' },
  { key: 'event_tags', label: 'Event ↔ tag links' },
  { key: 'metric_definitions', label: 'Metric definitions (taxonomy)' },
  { key: 'commitments', label: 'Commitments (time allocations + objectives)' },
  { key: 'commitment_history', label: 'Commitment daily history (satisfied/broken)' },
  { key: 'commitment_revisions', label: 'Commitment edit log' },
  { key: 'day_privacy', label: 'Day traffic lights (share links themselves are never exported)' },
];

export function DataExportView() {
  usePageView('page.data');
  const { token, loading, createToken, updateToken, rotateToken } = useExportToken();
  const [days, setDays] = useState('');
  const [copied, setCopied] = useState(false);

  if (loading) return <p>Loading…</p>;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const baseUrl = token ? `${origin}/api/export/${token.token}` : '';
  const daysNum = Number(days);
  const exportUrl = token
    ? Number.isFinite(daysNum) && daysNum > 0
      ? `${baseUrl}?days=${Math.floor(daysNum)}`
      : baseUrl
    : '';

  async function copy() {
    if (!exportUrl) return;
    await navigator.clipboard.writeText(exportUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Data export</h1>
        <p className="text-sm text-gray-500">
          Machine-readable JSON of everything you logged, for scripts, spreadsheets, or AI data-processing. Read-only;
          nothing can be written back through this URL.
        </p>
      </div>

      <div className="rounded border p-3 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-medium">JSON endpoint</h2>
          <p className="text-xs text-gray-500">Schema <code className="rounded bg-gray-100 px-1">cst.export.v1</code></p>
        </div>

        {!token ? (
          <Button type="button" onClick={() => void createToken()}>Create export token</Button>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs flex items-center gap-1">
                <input type="checkbox" checked={token.enabled} onChange={(e) => void updateToken({ enabled: e.target.checked })} />
                Enabled
              </label>
              <label className="text-xs text-gray-600 flex items-center gap-1">
                Limit to last
                <input
                  type="number"
                  min={1}
                  placeholder="all"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="w-20 rounded border px-2 py-0.5 text-xs"
                />
                days (optional)
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input className="flex-1 min-w-[240px] rounded border px-2 py-1 text-xs font-mono" readOnly value={exportUrl} />
              <Button type="button" variant="ghost" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy URL'}</Button>
              <Button type="button" variant="ghost" onClick={() => { track('data.json_preview'); window.open(exportUrl, '_blank'); }}>Open JSON</Button>
              <Button type="button" variant="ghost" onClick={() => void rotateToken()}>Rotate token</Button>
            </div>

            <p className="text-xs text-amber-700">Treat this URL as a secret — it grants read access to your data. Rotate to revoke.</p>

            <details className="text-xs">
              <summary className="cursor-pointer text-gray-600">How to call it</summary>
              <pre className="mt-2 overflow-x-auto rounded bg-gray-900 p-2 text-[11px] leading-relaxed text-gray-100">{`# Everything
curl -s "${baseUrl}" > cst.json

# Only recent data, only a few datasets
curl -s "${baseUrl}?days=90&datasets=events,metrics,tasks" > cst-recent.json

# Python
import json, urllib.request
with urllib.request.urlopen("${baseUrl}") as r:
    data = json.load(r)["data"]
    print(len(data["events"]), "events")`}</pre>
            </details>
          </>
        )}
      </div>

      <div className="rounded border p-3 space-y-2">
        <h2 className="font-medium">What&apos;s in the bundle</h2>
        <ul className="grid gap-1 text-sm text-gray-700 sm:grid-cols-2">
          {DATASETS.map((d) => (
            <li key={d.key} className="flex gap-2">
              <code className="rounded bg-gray-100 px-1 text-xs">{d.key}</code>
              <span className="text-xs">{d.label}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500">
          Response: <code className="rounded bg-gray-100 px-1">{'{ schema, generated_at, filters, counts, data }'}</code>.
          Rows are raw table rows (ISO-8601 timestamps in UTC), so relations stay joinable via ids.
        </p>
      </div>

      <AttachmentUsageCard />

      <TelemetrySettings />
    </div>
  );
}
