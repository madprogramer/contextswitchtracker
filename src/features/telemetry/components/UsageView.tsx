'use client';
/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { today } from '@/lib/utils/date';
import { featureDef } from '@/lib/telemetry/features';
import { groupUsage, summarizeUsage, type FeatureUsage, type TelemetryRow, type UsageBucket } from '@/lib/telemetry/summary';
import { TELEMETRY_MIGRATION_HINT, useTelemetry } from '../TelemetryProvider';
import { usePageView } from '../usePageView';

const BUCKETS: { key: UsageBucket; title: string; hint: string }[] = [
  { key: 'hot', title: 'Hot', hint: 'Used in the last 7 days (today included).' },
  { key: 'warm', title: 'Warm', hint: 'Last used 7–29 days ago.' },
  { key: 'languishing', title: 'Languishing', hint: 'Never used, or not used for 30+ days.' },
  { key: 'retired', title: 'Retired', hint: 'Present in old data but no longer in the feature catalogue.' },
];

function looksLikeMissingSchema(message: string) {
  return /PGRST205|does not exist|schema cache|telemetry_events|user_settings|increment_telemetry_event/i.test(message);
}

function UsageTable({ items, max30 }: { items: FeatureUsage[]; max30: number }) {
  if (items.length === 0) return <p className="text-xs text-gray-500">None.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b text-left text-gray-500">
            <th className="py-1 pr-2 font-normal">Feature</th>
            <th className="py-1 px-2 text-right font-normal" title="Uses in the last 7 days">7d</th>
            <th className="py-1 px-2 text-right font-normal" title="Uses in the last 30 days">30d</th>
            <th className="py-1 px-2 text-right font-normal" title="Uses in the last 90 days">90d</th>
            <th className="py-1 px-2 text-right font-normal" title="Days with at least one use in the last 90 days">Active days</th>
            <th className="py-1 px-2 font-normal">Last used</th>
            <th className="hidden py-1 pl-2 font-normal sm:table-cell">30-day usage</th>
          </tr>
        </thead>
        <tbody>
          {items.map((u) => {
            const pct = max30 > 0 ? Math.round((u.total30 / max30) * 100) : 0;
            const def = featureDef(u.feature);
            return (
              <tr key={u.feature} className="border-b border-gray-100 align-top">
                <td className="py-1 pr-2">
                  <div className="font-medium">{u.label}</div>
                  <div className="text-[10px] text-gray-400">
                    {u.category} · <code>{u.feature}</code>{def?.kind === 'page' ? ' · page' : ''}
                  </div>
                </td>
                <td className="py-1 px-2 text-right tabular-nums">{u.total7 || '·'}</td>
                <td className="py-1 px-2 text-right tabular-nums">{u.total30 || '·'}</td>
                <td className="py-1 px-2 text-right tabular-nums">{u.total90 || '·'}</td>
                <td className="py-1 px-2 text-right tabular-nums">{u.activeDays90 || '·'}</td>
                <td className="py-1 px-2 whitespace-nowrap text-gray-600">{u.lastUsed ?? 'never'}</td>
                <td className="hidden w-40 py-1 pl-2 sm:table-cell">
                  <div className="h-1.5 w-full rounded bg-gray-100">
                    {u.total30 > 0 && <div className="h-1.5 rounded bg-black" style={{ width: `${Math.max(3, pct)}%` }} />}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Usage summary: hot / warm / languishing features from opt-in telemetry. */
export function UsageView() {
  usePageView('page.usage');
  const { enabled, loading: settingsLoading, error: settingsError, deleteAll, refresh: refreshSetting } = useTelemetry();
  const [rows, setRows] = useState<TelemetryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await supabase
      .from('telemetry_events')
      .select('feature,day,count,last_used_at')
      .order('day', { ascending: false })
      .limit(5000);
    if (queryError) setError(queryError.message);
    else setRows((data ?? []) as TelemetryRow[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const day = today();
  const usage = useMemo(() => summarizeUsage(rows, day), [rows, day]);
  const groups = useMemo(() => groupUsage(usage), [usage]);
  const max30 = useMemo(() => Math.max(0, ...usage.map((u) => u.total30)), [usage]);

  async function onDelete() {
    if (!window.confirm('Delete all stored feature-usage telemetry? This cannot be undone.')) return;
    setBusy(true);
    setMessage(null);
    const ok = await deleteAll();
    setBusy(false);
    if (ok) {
      setRows([]);
      setMessage('All stored telemetry was deleted.');
    }
    void refreshSetting();
  }

  const queryError = error ?? (settingsError && !enabled ? null : settingsError);
  const missingSchema = ((error && looksLikeMissingSchema(error)) || (settingsError && looksLikeMissingSchema(settingsError)));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Usage</h1>
        <p className="text-sm text-gray-500">
          Which features you use most, and which are languishing. Built from optional opt-in telemetry: feature names,
          local dates and counts only — never content. Settings live under{' '}
          <Link href="/data#telemetry" className="underline">Data → Usage telemetry</Link>.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded border p-3 text-xs">
        {settingsLoading ? (
          <span className="text-gray-500">Checking telemetry setting…</span>
        ) : enabled ? (
          <span className="text-green-700">Telemetry is on (opt-in).</span>
        ) : (
          <span className="text-gray-600">
            Telemetry is off — no new data is being collected. You can still view data collected earlier, or turn it on
            in <Link href="/data#telemetry" className="underline">Data</Link>.
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" onClick={() => { void load(); void refreshSetting(); }} disabled={loading}>Refresh</Button>
          <Button type="button" variant="ghost" onClick={() => void onDelete()} disabled={busy}>Delete all telemetry</Button>
        </span>
      </div>

      {message && <p className="text-xs text-green-700">{message}</p>}
      {queryError && (
        <p className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {queryError}
          {missingSchema && <> — {TELEMETRY_MIGRATION_HINT}</>}
        </p>
      )}

      {loading || settingsLoading ? (
        <p className="text-sm text-gray-500">Loading usage…</p>
      ) : (
        <>
          <div className="grid gap-2 text-xs sm:grid-cols-4">
            {BUCKETS.map((b) => (
              <div key={b.key} className="rounded border p-2">
                <div className="font-medium">{b.title} <span className="text-gray-400">({groups[b.key].length})</span></div>
                <div className="mt-0.5 text-gray-500">{b.hint}</div>
              </div>
            ))}
          </div>

          {BUCKETS.map((b) => (
            <section key={b.key} className="space-y-2">
              <div>
                <h2 className="font-medium">{b.title} <span className="text-sm font-normal text-gray-400">({groups[b.key].length})</span></h2>
                <p className="text-xs text-gray-500">{b.hint}</p>
              </div>
              {b.key === 'retired' && groups[b.key].length === 0 ? null : (
                <UsageTable items={groups[b.key]} max30={max30} />
              )}
            </section>
          ))}

          <p className="text-xs text-gray-400">
            {groups.languishing.length} of {usage.filter((u) => u.known).length} catalogued features are languishing
            (including never-used ones). Rows count uses per feature per local day; one use = one action or page view.
          </p>
        </>
      )}
    </div>
  );
}
