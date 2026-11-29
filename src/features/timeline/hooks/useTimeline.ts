/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds } from '@/lib/utils/date';
import { formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Event, Interruption } from '../types';

export type TimelineEntry =
  | { kind: 'event'; at: string; item: Event }
  | { kind: 'interruption'; at: string; item: Interruption };

export function useTimeline(range: DateRange = 'today') {
  const supabase = createClient();
  const bounds = getDateBounds(range);
  const [events, setEvents] = useState<Event[]>([]);
  const [interruptions, setInterruptions] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    let eq = supabase.from('events').select('*').order('occurred_at', { ascending: false }).limit(200);
    let iq = supabase.from('interruptions').select('*').order('occurred_at', { ascending: false }).limit(200);
    if (bounds.from) {
      eq = eq.gte('occurred_at', bounds.from.toISOString());
      iq = iq.gte('occurred_at', bounds.from.toISOString());
    }
    if (bounds.to) {
      eq = eq.lte('occurred_at', bounds.to.toISOString());
      iq = iq.lte('occurred_at', bounds.to.toISOString());
    }
    const [{ data: e }, { data: i }] = await Promise.all([eq, iq]);
    setEvents((e ?? []) as Event[]);
    setInterruptions((i ?? []) as Interruption[]);
    setLoading(false);
  }, [supabase, bounds.from, bounds.to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('events')
      .insert({ user_id: userData.user.id, title: title.trim(), occurred_at: new Date().toISOString() })
      .select()
      .single();
    if (data) {
      setEvents((prev) => [data as Event, ...prev]);
      setTitle('');
    }
  }

  async function addInterruption(interruptionTitle: string) {
    if (!interruptionTitle.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('interruptions')
      .insert({ user_id: userData.user.id, title: interruptionTitle.trim(), occurred_at: new Date().toISOString() })
      .select()
      .single();
    if (data) {
      setInterruptions((prev) => [data as Interruption, ...prev]);
    }
  }

  async function removeEvent(id: string) {
    await supabase.from('events').delete().eq('id', id);
    setEvents((prev) => prev.filter((x) => x.id !== id));
  }

  const entries: TimelineEntry[] = [
    ...events.map((e) => ({ kind: 'event' as const, at: e.occurred_at, item: e })),
    ...interruptions.map((i) => ({ kind: 'interruption' as const, at: i.occurred_at, item: i })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return { events, interruptions, entries, title, setTitle, loading, addEvent, addInterruption, removeEvent, formatDateTime };
}
