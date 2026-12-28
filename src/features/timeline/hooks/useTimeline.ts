/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds } from '@/lib/utils/date';
import { formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Event, Interruption, Metric } from '../types';

export type TimelineEntry =
  | { kind: 'event'; at: string; item: Event }
  | { kind: 'interruption'; at: string; item: Interruption }
  | { kind: 'metric'; at: string; item: Metric };

export function useTimeline(range: DateRange = 'today') {
  const supabase = createClient();
  const [events, setEvents] = useState<Event[]>([]);
  const [interruptions, setInterruptions] = useState<Interruption[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [recentMetrics, setRecentMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const bounds = getDateBounds(range);
    let eq = supabase.from('events').select('*').eq('kind', 'log').order('occurred_at', { ascending: false }).limit(200);
    let iq = supabase.from('interruptions').select('*').order('occurred_at', { ascending: false }).limit(200);
    let mq = supabase.from('metrics').select('*').order('recorded_at', { ascending: false }).limit(200);
    if (bounds.from) {
      eq = eq.gte('occurred_at', bounds.from.toISOString());
      iq = iq.gte('occurred_at', bounds.from.toISOString());
      mq = mq.gte('recorded_at', bounds.from.toISOString());
    }
    if (bounds.to) {
      eq = eq.lte('occurred_at', bounds.to.toISOString());
      iq = iq.lte('occurred_at', bounds.to.toISOString());
      mq = mq.lte('recorded_at', bounds.to.toISOString());
    }
    const recentQ = supabase.from('metrics').select('*').order('recorded_at', { ascending: false }).limit(50);
    const [{ data: e }, { data: i }, { data: m }, { data: rm }] = await Promise.all([eq, iq, mq, recentQ]);
    setEvents((e ?? []) as Event[]);
    setInterruptions((i ?? []) as Interruption[]);
    setMetrics((m ?? []) as Metric[]);
    setRecentMetrics((rm ?? []) as Metric[]);
    setLoading(false);
  }, [supabase, range]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addEvent(title: string): Promise<Event | null> {
    if (!title.trim()) return null;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data } = await supabase
      .from('events')
      .insert({ user_id: userData.user.id, title: title.trim(), occurred_at: new Date().toISOString(), kind: 'log' })
      .select()
      .single();
    if (data) setEvents((prev) => [data as Event, ...prev]);
    return (data as Event | null) ?? null;
  }

  async function addInterruption(title: string) {
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('interruptions')
      .insert({ user_id: userData.user.id, title: title.trim(), occurred_at: new Date().toISOString() })
      .select()
      .single();
    if (data) setInterruptions((prev) => [data as Interruption, ...prev]);
  }

  async function resolveMetricDefinition(name: string, userId: string) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { data: found } = await supabase
      .from('metric_definitions')
      .select('*')
      .eq('user_id', userId)
      .ilike('name', trimmed)
      .limit(1)
      .maybeSingle();
    if (found) return found as { id: string; name: string };
    const { data: created, error } = await supabase
      .from('metric_definitions')
      .insert({ user_id: userId, name: trimmed })
      .select()
      .single();
    if (!error && created) return created as { id: string; name: string };
    // conflict fallback
    const { data: found2 } = await supabase
      .from('metric_definitions')
      .select('*')
      .eq('user_id', userId)
      .ilike('name', trimmed)
      .limit(1)
      .maybeSingle();
    return (found2 as { id: string; name: string } | null) ?? null;
  }

  async function addMetric(name: string, value: number) {
    if (!name.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const def = await resolveMetricDefinition(name, userData.user.id);
    const canonicalName = def?.name ?? name.trim();
    const { data } = await supabase
      .from('metrics')
      .insert({ user_id: userData.user.id, metric_definition_id: def?.id ?? null, name: canonicalName, value, unit: null, recorded_at: new Date().toISOString() })
      .select()
      .single();
    if (data) {
      const m = data as Metric;
      setMetrics((prev) => [m, ...prev]);
      setRecentMetrics((prev) => [m, ...prev.filter((x) => x.id !== m.id)].slice(0, 50));
    }
  }

  async function removeEvent(id: string) {
    await supabase.from('events').delete().eq('id', id);
    setEvents((prev) => prev.filter((x) => x.id !== id));
  }

  async function removeMetric(id: string) {
    await supabase.from('metrics').delete().eq('id', id);
    setMetrics((prev) => prev.filter((x) => x.id !== id));
    setRecentMetrics((prev) => prev.filter((x) => x.id !== id));
  }

  async function updateMetric(id: string, name: string, value: number, recordedAt: string) {
    const { data: userData } = await supabase.auth.getUser();
    const def = userData.user ? await resolveMetricDefinition(name, userData.user.id) : null;
    const canonicalName = def?.name ?? name.trim();
    const { data } = await supabase
      .from('metrics')
      .update({ name: canonicalName, metric_definition_id: def?.id ?? null, value, unit: null, recorded_at: recordedAt })
      .eq('id', id)
      .select()
      .single();
    if (data) {
      const mm = data as Metric;
      setMetrics((prev) => prev.map((m) => (m.id === id ? mm : m)));
      setRecentMetrics((prev) => prev.map((m) => (m.id === id ? mm : m)));
    }
  }

  async function renameMetric(oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      // Update definition (trigger will sync metrics.name if migration applied); also update metrics directly for safety.
      const { data: def } = await supabase.from('metric_definitions').select('id').eq('user_id', userData.user.id).ilike('name', oldName).limit(1).maybeSingle();
      if (def?.id) {
        await supabase.from('metric_definitions').update({ name: trimmed }).eq('id', def.id);
      } else {
        await resolveMetricDefinition(trimmed, userData.user.id);
      }
    }
    const { error } = await supabase.from('metrics').update({ name: trimmed }).eq('name', oldName);
    if (error) { console.error('renameMetric:', error.message); return; }
    setMetrics((prev) => prev.map((m) => (m.name === oldName ? { ...m, name: trimmed } : m)));
    setRecentMetrics((prev) => prev.map((m) => (m.name === oldName ? { ...m, name: trimmed } : m)));
  }

  async function updateEvent(id: string, title: string, occurredAt: string) {
    const { data } = await supabase
      .from('events')
      .update({ title: title.trim(), occurred_at: occurredAt })
      .eq('id', id)
      .select()
      .single();
    if (data) setEvents((prev) => prev.map((e) => (e.id === id ? (data as Event) : e)));
  }

  async function updateInterruption(id: string, title: string, occurredAt: string) {
    const { data } = await supabase
      .from('interruptions')
      .update({ title: title.trim(), occurred_at: occurredAt })
      .eq('id', id)
      .select()
      .single();
    if (data) setInterruptions((prev) => prev.map((i) => (i.id === id ? (data as Interruption) : i)));
  }

  const entries = useMemo<TimelineEntry[]>(() => [
    ...events.map((e) => ({ kind: 'event' as const, at: e.occurred_at, item: e })),
    ...interruptions.map((i) => ({ kind: 'interruption' as const, at: i.occurred_at, item: i })),
    ...metrics.map((m) => ({ kind: 'metric' as const, at: m.recorded_at, item: m })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)), [events, interruptions, metrics]);

  return { events, interruptions, metrics, recentMetrics, entries, loading, reload: load, addEvent, addInterruption, addMetric, removeEvent, removeMetric, updateEvent, updateInterruption, updateMetric, renameMetric, formatDateTime };
}
