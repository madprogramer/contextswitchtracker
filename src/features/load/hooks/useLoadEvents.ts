import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  EVENT_COLUMNS,
  deriveEventEnds,
  eventFromRow,
  expandRecurringEvents,
  type ScheduleEvent,
} from '@/lib/utils/schedule';
import type { LoadEvent } from '@/lib/utils/dayLoad';

type Row = Record<string, unknown>;

/**
 * Calendar entries (expanded recurrences) for the load horizon. Linked
 * task ↔ event pairs are coalesced by the view, not here.
 */
export function useLoadEvents(fromIso: string, toIso: string) {
  const supabase = createClient();
  const [events, setEvents] = useState<LoadEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      const [overlap, recurring] = await Promise.all([
        supabase
          .from('events')
          .select(EVENT_COLUMNS)
          .in('kind', ['appointment', 'key_date'])
          .lte('occurred_at', toIso)
          .or(`ends_at.gte.${fromIso},occurred_at.gte.${fromIso}`)
          .order('occurred_at', { ascending: true })
          .limit(2000),
        supabase
          .from('events')
          .select(EVENT_COLUMNS)
          .in('kind', ['appointment', 'key_date'])
          .not('recurrence', 'is', null)
          .lte('occurred_at', toIso)
          .order('occurred_at', { ascending: true })
          .limit(2000),
      ]);
      if (cancelled) return;
      const errors = [overlap.error, recurring.error].filter(Boolean).map((err) => err!.message);
      const rows = new Map<string, Row>();
      for (const list of [overlap.data ?? [], recurring.data ?? []]) {
        for (const row of list as Row[]) rows.set(String(row.id), row);
      }
      const base = Array.from(rows.values()).map((row) => eventFromRow(row, 'event'));
      const storedEndById = new Map(base.map((event) => [event.id, event.end ?? null]));
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const expanded = expandRecurringEvents(base, fromIso, toIso, tz)
        .filter((item): item is ScheduleEvent => item.kind === 'event');
      const derived = deriveEventEnds(expanded, tz)
        .filter((item): item is ScheduleEvent => item.kind === 'event' && item.eventKind !== 'log');
      setEvents(
        derived.map((event) => ({
          id: event.id,
          title: event.title,
          start: event.start,
          end: event.end ?? null,
          allDay: event.allDay ?? false,
          eventKind: event.eventKind ?? 'log',
          sourceTaskId: event.sourceTaskId ?? null,
          seriesId: event.seriesId ?? null,
          seriesStart: event.seriesStart ?? event.start,
          seriesEnd: event.seriesId
            ? event.seriesEnd ?? null
            : storedEndById.get(event.id) ?? event.end ?? null,
          storedEnd: event.seriesId
            ? event.seriesEnd ?? null
            : storedEndById.get(event.id) ?? null,
          recurrence: event.seriesRecurrence ?? event.recurrence ?? null,
        })),
      );
      setError(errors.length > 0 ? errors.join('; ') : null);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [supabase, fromIso, toIso, refreshKey]);

  return { events, loading, error, reload };
}
