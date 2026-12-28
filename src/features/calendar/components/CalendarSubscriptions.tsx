'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { createClient } from '@/lib/supabase/client';
import { insertTask, newTaskUid } from '@/features/tasks/api';
import { useCalendarSubscriptions } from '../hooks/useCalendarSubscriptions';
import type { ImportedCalendarEvent } from '../hooks/useCalendarSubscriptions';
import { track } from '@/lib/telemetry/client';

export function CalendarSubscriptions() {
  const supabase = createClient();
  const { subs, loading, fetching, results, addSubscription, removeSubscription, toggleEnabled, fetchEvents } = useCalendarSubscriptions();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [imported, setImported] = useState<Set<string>>(new Set());

  const upcoming = useMemo(() => {
    const all: Array<ImportedCalendarEvent & { subName: string; color: string | null }> = [];
    for (const r of results) {
      for (const e of r.events) all.push({ ...e, subName: r.name, color: r.color });
    }
    return all.sort((a, b) => a.start.localeCompare(b.start));
  }, [results]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !url.trim() || adding) return;
    setAdding(true);
    await addSubscription(name, url);
    setName('');
    setUrl('');
    setAdding(false);
  }

  async function importAsEvent(ev: ImportedCalendarEvent) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const occurredAt = ev.allDay ? new Date(`${ev.date ?? ev.start.slice(0, 10)}T00:00:00`).toISOString() : ev.start;
    // All-day endDate is exclusive; stored events use an inclusive end-of-day date.
    let endsAt: string | null = null;
    if (ev.allDay) {
      const endDate = ev.endDate ?? ev.date;
      if (endDate) {
        const [y, m, d] = endDate.split('-').map(Number);
        const lastDay = new Date(y, m - 1, d - 1, 23, 59, 0);
        const startDay = new Date(occurredAt);
        if (lastDay.getTime() > startDay.getTime()) endsAt = lastDay.toISOString();
      }
    } else if (ev.end) {
      endsAt = ev.end;
    }
    // De-duplicate without a schema change: same title at the same instant = already imported.
    const { data: existing } = await supabase
      .from('events')
      .select('id')
      .eq('occurred_at', occurredAt)
      .eq('title', ev.title)
      .limit(1);
    if (existing && existing.length > 0) {
      setImported((prev) => new Set(prev).add(`event:${ev.uid}`));
      return;
    }
    const { error } = await supabase.from('events').insert({
      user_id: userData.user.id,
      title: ev.title,
      notes: [ev.sourceName ? `Imported from: ${ev.sourceName}` : null, ev.description || null].filter(Boolean).join('\n') || null,
      occurred_at: occurredAt,
      kind: 'appointment',
      ends_at: endsAt,
      all_day: ev.allDay,
    });
    if (!error) {
      setImported((prev) => new Set(prev).add(`event:${ev.uid}`));
      track('external.import_event');
    } else console.error('importAsEvent:', error.message);
  }

  async function importAsTask(ev: ImportedCalendarEvent) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    // tasks.uid is required (VTODO). Reusing the external UID makes re-imports idempotent
    // via the (user_id, uid) unique constraint.
    const { error } = await insertTask(supabase, userData.user.id, {
      uid: ev.uid || newTaskUid(),
      title: ev.title,
      notes: [ev.sourceName ? `Imported from: ${ev.sourceName}` : null, ev.description || null].filter(Boolean).join('\n') || null,
      // All-day items become date-only tasks (23:59 local, due_all_day); timed ones keep start/end.
      ...(ev.allDay
        ? { due_at: new Date(`${ev.date ?? ev.start.slice(0, 10)}T23:59:00`).toISOString(), due_all_day: true }
        : { dtstart_at: ev.start, due_at: ev.end ?? ev.start }),
    });
    // 23505 = unique violation: already imported earlier.
    if (!error || error.code === '23505') {
      setImported((prev) => new Set(prev).add(`task:${ev.uid}`));
      if (!error) track('external.import_task');
    } else console.error('importAsTask:', error.message);
  }

  if (loading) return <p className="text-sm text-gray-500">Loading calendar subscriptions…</p>;

  return (
    <section id="external" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="font-medium">External calendars (import/subscribe)</h2>
          <p className="text-xs text-gray-500">Subscribe to ICS calendar URLs to see upcoming events. Private calendar URLs are secrets; they are stored in your account and fetched server-side only.</p>
        </div>
        <Button type="button" variant="ghost" onClick={() => void fetchEvents()} disabled={fetching || subs.length === 0}>{fetching ? 'Refreshing…' : 'Refresh'}</Button>
      </div>

      <form onSubmit={onAdd} className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Calendar name" />
        <input className="flex-1 min-w-[220px] rounded border px-3 py-2 text-sm" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="ICS URL (secret if private)" type="url" />
        <Button type="submit" disabled={adding || !name.trim() || !url.trim()}>{adding ? 'Adding…' : 'Add'}</Button>
      </form>

      <ul className="space-y-1">
        {subs.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={s.enabled} onChange={(e) => void toggleEnabled(s.id, e.target.checked)} />
              <span>{s.name}</span>
            </label>
            <span className="text-xs text-gray-400">{s.enabled ? 'enabled' : 'disabled'}</span>
            {s.last_fetched_at && <span className="text-xs text-gray-400">fetched {new Date(s.last_fetched_at).toLocaleString()}</span>}
            <Button type="button" variant="danger" onClick={() => void removeSubscription(s.id)}>remove</Button>
          </li>
        ))}
        {subs.length === 0 && <li className="text-xs text-gray-500">No subscriptions yet.</li>}
      </ul>

      {results.some((r) => r.error) && (
        <div className="text-xs text-amber-700 space-y-1">
          {results.filter((r) => r.error).map((r) => <p key={r.subscriptionId}>{r.name}: {r.error}</p>)}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">Upcoming ({upcoming.length})</p>
        <ul className="space-y-2 max-h-80 overflow-auto">
          {upcoming.map((ev) => {
            const key = ev.uid || `${ev.start}-${ev.title}`;
            return (
              <li key={key} className="border rounded p-2 text-sm space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-gray-500">
                    {ev.allDay
                      ? `${new Date(`${ev.date ?? ev.start.slice(0, 10)}T00:00:00`).toLocaleDateString()} (all day)`
                      : `${new Date(ev.start).toLocaleString()}${ev.end ? ` – ${new Date(ev.end).toLocaleTimeString()}` : ''}`}
                    {ev.recurring ? ' ↻' : ''}
                  </span>
                  <span className="text-xs text-gray-400">{ev.subName}</span>
                </div>
                <div className="font-medium">{ev.title}</div>
                {ev.description && <div className="text-xs text-gray-500 line-clamp-2">{ev.description}</div>}
                <div className="flex gap-2 flex-wrap">
                  <Button type="button" variant="ghost" onClick={() => void importAsEvent(ev)} disabled={imported.has(`event:${ev.uid}`)}>{imported.has(`event:${ev.uid}`) ? 'Imported as event' : 'Import as event'}</Button>
                  <Button type="button" variant="ghost" onClick={() => void importAsTask(ev)} disabled={imported.has(`task:${ev.uid}`)}>{imported.has(`task:${ev.uid}`) ? 'Imported as task' : 'Import as task'}</Button>
                </div>
              </li>
            );
          })}
          {upcoming.length === 0 && <li className="text-xs text-gray-500">No upcoming events loaded. Add a subscription and click Refresh.</li>}
        </ul>
      </div>
    </section>
  );
}
