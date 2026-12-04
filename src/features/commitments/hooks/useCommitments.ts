/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { today, toLocalDateString } from '@/lib/utils/date';
import type { Commitment, CommitmentInsert, CommitmentTimeLog, CommitmentUpdate } from '../types';

type EventRow = { id: string; occurred_at: string };

export function useCommitments() {
  const supabase = createClient();
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [timeLogs, setTimeLogs] = useState<CommitmentTimeLog[]>([]);
  const [metricLatest, setMetricLatest] = useState<Record<string, number | null>>({});
  const [tagEventHours, setTagEventHours] = useState<Record<string, string[]>>({}); // tag_id -> ["YYYY-MM-DDTHH", ...]
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setLoading(false); return; }
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const sinceStr = toLocalDateString(since);

    const [{ data: cs }, { data: events }] = await Promise.all([
      supabase.from('commitments').select('*').order('created_at', { ascending: false }),
      supabase.from('events').select('id, occurred_at').gte('occurred_at', new Date(sinceStr + 'T00:00:00').toISOString()).order('occurred_at', { ascending: false }).limit(2000),
    ]);
    const list = (cs ?? []) as Commitment[];
    setCommitments(list);
    setTimeLogs([]);

    const evs = (events ?? []) as EventRow[];
    const eventIds = evs.map((e) => e.id);
    const hoursByTag: Record<string, string[]> = {};
    if (eventIds.length > 0) {
      const { data: links } = await supabase.from('event_tags').select('event_id, tag_id').in('event_id', eventIds);
      const eventById = new Map(evs.map((e) => [e.id, e]));
      for (const l of (links ?? []) as { event_id: string; tag_id: string }[]) {
        const ev = eventById.get(l.event_id);
        if (!ev) continue;
        // Hour-bin: floor to local hour. A single event at 10:44 counts as the 10:00-11:00 hour.
        // Multiple events in the same hour bin count once. Extensible later (e.g. duration weighting).
        const d = new Date(ev.occurred_at);
        const key = `${toLocalDateString(d)}T${String(d.getHours()).padStart(2, '0')}`;
        (hoursByTag[l.tag_id] ??= []).push(key);
      }
    }
    // dedupe
    for (const k of Object.keys(hoursByTag)) hoursByTag[k] = Array.from(new Set(hoursByTag[k]));
    setTagEventHours(hoursByTag);

    const metricNames = Array.from(new Set(list.filter((c) => c.type === 'objective' && c.metric_name).map((c) => c.metric_name as string)));
    const entries = await Promise.all(metricNames.map(async (name) => {
      const { data } = await supabase.from('metrics').select('value').eq('name', name).order('recorded_at', { ascending: false }).limit(1);
      const v = (data?.[0] as { value: number | null } | undefined)?.value ?? null;
      return [name, v] as const;
    }));
    setMetricLatest(Object.fromEntries(entries));
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function addCommitment(input: Omit<CommitmentInsert, 'user_id'>) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase.from('commitments').insert({ ...input, user_id: userData.user.id }).select().single();
    if (error) { console.error('addCommitment:', error.message); return null; }
    if (data) setCommitments((prev) => [data as Commitment, ...prev]);
    return (data as Commitment) ?? null;
  }

  async function updateCommitment(id: string, patch: CommitmentUpdate) {
    const { data, error } = await supabase.from('commitments').update(patch).eq('id', id).select().single();
    if (error) { console.error('updateCommitment:', error.message); return null; }
    if (data) setCommitments((prev) => prev.map((c) => (c.id === id ? (data as Commitment) : c)));
    return (data as Commitment) ?? null;
  }

  async function removeCommitment(id: string) {
    await supabase.from('commitments').delete().eq('id', id);
    setCommitments((prev) => prev.filter((c) => c.id !== id));
    setTimeLogs((prev) => prev.filter((l) => l.commitment_id !== id));
  }

  async function logTime() {
    // Deprecated: time allocation is now computed from tagged event hour-bins.
    return null;
  }

  function hoursForPeriod(c: Commitment): number {
    if (!c.tag_id) return 0;
    const bins = tagEventHours[c.tag_id] ?? [];
    const t = today();
    if (c.period === 'day') {
      return bins.filter((b) => b.startsWith(t + 'T')).length;
    }
    // week = last 7 days
    const from = new Date();
    from.setDate(from.getDate() - 6);
    const fromStr = toLocalDateString(from);
    return bins.filter((b) => b.slice(0, 10) >= fromStr && b.slice(0, 10) <= t).length;
  }

  function objectiveStatus(c: Commitment): 'on_track' | 'off_track' | 'no_data' {
    const v = c.metric_name ? metricLatest[c.metric_name] : null;
    if (v == null) return 'no_data';
    if (c.direction === 'above') return (c.target_value != null && v >= c.target_value) ? 'on_track' : 'off_track';
    if (c.direction === 'below') return (c.target_value != null && v <= c.target_value) ? 'on_track' : 'off_track';
    if (c.direction === 'between') {
      const min = c.range_min ?? -Infinity;
      const max = c.range_max ?? Infinity;
      return v >= min && v <= max ? 'on_track' : 'off_track';
    }
    return 'no_data';
  }

  const needsReview = useMemo(() => {
    const t = today();
    return commitments.filter((c) => c.status === 'active' && ((c.review_on && c.review_on <= t) || (c.ends_on && c.ends_on <= t)));
  }, [commitments]);

  return { commitments, timeLogs, metricLatest, tagEventHours, loading, addCommitment, updateCommitment, removeCommitment, logTime, hoursForPeriod, objectiveStatus, needsReview, reload: load };
}
