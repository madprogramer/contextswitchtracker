'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { TELEMETRY_MIGRATION_HINT, useTelemetry } from '../TelemetryProvider';

function looksLikeMissingSchema(message: string) {
  return /PGRST205|does not exist|schema cache|user_settings|telemetry_events|increment_telemetry_event/i.test(message);
}

/** Opt-in switch + deletion control for feature-usage telemetry. */
export function TelemetrySettings() {
  const { enabled, loading, error, setEnabled, deleteAll } = useTelemetry();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle(value: boolean) {
    setBusy(true);
    setMessage(null);
    const ok = await setEnabled(value);
    setBusy(false);
    if (ok) {
      setMessage(
        value
          ? 'Telemetry is on. Only feature names, local dates and counts are stored.'
          : 'Telemetry is off. Collection stopped and the local queue was cleared.',
      );
    }
  }

  async function onDelete() {
    if (!window.confirm('Delete all stored feature-usage telemetry? This cannot be undone.')) return;
    setBusy(true);
    setMessage(null);
    const ok = await deleteAll();
    setBusy(false);
    if (ok) setMessage('All stored telemetry was deleted.');
  }

  return (
    <section id="telemetry" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-medium">Usage telemetry (optional)</h2>
        <p className="text-xs text-gray-500">
          Off by default. When enabled, the app stores only feature names, your local date and a count
          (e.g. <code className="rounded bg-gray-100 px-1">calendar.view.week · 2026-12-19 · 3</code>) so you can see
          which features you use and which are languishing. No titles, notes, tags, metric values, URLs, tokens,
          IP addresses or third-party scripts are involved. Owner-only via RLS.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Loading telemetry setting…</p>
      ) : (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={enabled}
            disabled={busy}
            onChange={(e) => void toggle(e.target.checked)}
          />
          <span>
            Enable optional feature-usage telemetry
            <span className="block text-xs text-gray-500">
              Turning this off stops collection immediately and clears the local queue.
            </span>
          </span>
        </label>
      )}

      {error && (
        <p className="text-xs text-red-700">
          {error}
          {looksLikeMissingSchema(error) && <> — {TELEMETRY_MIGRATION_HINT}</>}
        </p>
      )}
      {message && <p className="text-xs text-green-700">{message}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Link href="/usage" className="text-xs underline">View usage summary →</Link>
        <Button type="button" variant="ghost" onClick={() => void onDelete()} disabled={busy}>
          Delete all telemetry
        </Button>
      </div>
    </section>
  );
}
