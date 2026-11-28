/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTime } from '@/lib/utils/date';
import type { Event, Interruption } from '../types';

export type TimelineEntry =
  | { kind: 'event'; at: string; item: Event }
  | { kind: 'interruption'; at: string; item: Interruption };

export function useTimeline() {
  const supabase = createClient();
  const [events, setEvents] = useState<Event[]>([]);
  const [interruptions, setInterruptions] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [{ data: e }, { data: i }] = await Promise.all([
      supabase.from('events').select('*').order('occurred_at', { ascending: false }).limit(100),
      supabase.from('interruptions').select('*').order('occurred_at', { ascending: false }).limit(100),
    ]);
    setEvents((e ?? []) as Event[]);
    setInterruptions((i ?? []) as Interruption[]);
    setLoading(false);
  }, [supabase]);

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

  async function removeEvent(id: string) {
    await supabase.from('events').delete().eq('id', id);
    setEvents((prev) => prev.filter((x) => x.id !== id));
  }

  const entries: TimelineEntry[] = [
    ...events.map((e) => ({ kind: 'event' as const, at: e.occurred_at, item: e })),
    ...interruptions.map((i) => ({ kind: 'interruption' as const, at: i.occurred_at, item: i })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return { events, interruptions, entries, title, setTitle, loading, addEvent, removeEvent, formatDateTime };
}
