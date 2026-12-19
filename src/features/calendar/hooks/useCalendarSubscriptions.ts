/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';

export type CalendarSubscription = {
  id: string;
  user_id: string;
  name: string;
  url: string;
  color: string | null;
  enabled: boolean;
  last_fetched_at: string | null;
  created_at: string;
  updated_at: string;
};

export type { ParsedICSEvent as ImportedCalendarEvent } from '@/lib/utils/ics-parse';
import type { ParsedICSEvent as ImportedCalendarEvent } from '@/lib/utils/ics-parse';

export type SubscriptionFetchResult = {
  subscriptionId: string;
  name: string;
  color: string | null;
  events: ImportedCalendarEvent[];
  error?: string;
};

export function useCalendarSubscriptions() {
  const supabase = createClient();
  const [subs, setSubs] = useState<CalendarSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [results, setResults] = useState<SubscriptionFetchResult[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('calendar_subscriptions').select('*').order('created_at', { ascending: true });
    setSubs((data ?? []) as CalendarSubscription[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function addSubscription(name: string, url: string) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('calendar_subscriptions')
      .insert({ user_id: userData.user.id, name: name.trim(), url: url.trim() })
      .select()
      .single();
    if (error) { console.error('addSubscription:', error.message); return null; }
    setSubs((prev) => [...prev, data as CalendarSubscription]);
    track('external.add');
    return data as CalendarSubscription;
  }

  async function removeSubscription(id: string) {
    await supabase.from('calendar_subscriptions').delete().eq('id', id);
    setSubs((prev) => prev.filter((s) => s.id !== id));
    setResults((prev) => prev.filter((r) => r.subscriptionId !== id));
  }

  async function toggleEnabled(id: string, enabled: boolean) {
    const { data } = await supabase.from('calendar_subscriptions').update({ enabled, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (data) setSubs((prev) => prev.map((s) => (s.id === id ? (data as CalendarSubscription) : s)));
  }

  async function fetchEvents() {
    setFetching(true);
    try {
      const res = await fetch(`/api/calendar/subscriptions/events?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`, { cache: 'no-store' });
      const json = await res.json();
      if (res.ok) {
        setResults((json.subscriptions ?? []) as SubscriptionFetchResult[]);
        track('external.refresh');
      } else console.error('fetchEvents:', json.error);
    } finally {
      setFetching(false);
    }
  }

  return { subs, loading, fetching, results, addSubscription, removeSubscription, toggleEnabled, fetchEvents, reload: load };
}
