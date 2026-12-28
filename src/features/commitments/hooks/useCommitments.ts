/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { today, toLocalDateString } from '@/lib/utils/date';
import { track } from '@/lib/telemetry/client';
import {
  REVISION_FIELDS,
  type Commitment,
  type CommitmentHistory,
  type CommitmentInsert,
  type CommitmentOutcome,
  type CommitmentRevision,
  type CommitmentTimeLog,
  type CommitmentUpdate,
} from '../types';

type EventRow = { id: string; occurred_at: string };
type MetricRow = { name: string; value: number | null; recorded_at: string };

const HISTORY_DAYS = 90;

function shiftDate(date: string, days: number) {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return toLocalDateString(d);
}

export function useCommitments() {
  const supabase = createClient();
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [timeLogs, setTimeLogs] = useState<CommitmentTimeLog[]>([]);
  const [metricLatest, setMetricLatest] = useState<Record<string, number | null>>({});
  const [tagDayHours, setTagDayHours] = useState<Record<string, Record<string, number>>>({}); // tag_id -> date -> distinct hour bins
  const [history, setHistory] = useState<CommitmentHistory[]>([]);
  const [revisions, setRevisions] = useState<CommitmentRevision[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setLoading(false); return; }
    const userId = userData.user.id;
    const since = new Date();
    since.setDate(since.getDate() - (HISTORY_DAYS - 1));
    const sinceStr = toLocalDateString(since);
    const sinceIso = new Date(sinceStr + 'T00:00:00').toISOString();

    const [{ data: cs }, { data: events }, { data: hist }, { data: revs }] = await Promise.all([
      supabase.from('commitments').select('*').order('created_at', { ascending: false }),
      supabase.from('events').select('id, occurred_at').eq('kind', 'log').gte('occurred_at', sinceIso).order('occurred_at', { ascending: false }).limit(5000),
      supabase.from('commitment_history').select('*').gte('date', sinceStr).order('date', { ascending: true }),
      supabase.from('commitment_revisions').select('*').order('changed_at', { ascending: false }).limit(500),
    ]);
    const list = (cs ?? []) as Commitment[];
    setCommitments(list);
    setTimeLogs([]);
    setHistory((hist ?? []) as CommitmentHistory[]);
    setRevisions((revs ?? []) as CommitmentRevision[]);

    // Build distinct local hour bins per tag per day (10:44 -> 10:00-11:00).
    const evs = (events ?? []) as EventRow[];
    const eventIds = evs.map((e) => e.id);
    const binsByTagDay: Record<string, Record<string, Set<string>>> = {};
    if (eventIds.length > 0) {
      const { data: links } = await supabase.from('event_tags').select('event_id, tag_id').in('event_id', eventIds);
      const eventById = new Map(evs.map((e) => [e.id, e]));
      for (const l of (links ?? []) as { event_id: string; tag_id: string }[]) {
        const ev = eventById.get(l.event_id);
        if (!ev) continue;
        const d = new Date(ev.occurred_at);
        const date = toLocalDateString(d);
        const hour = String(d.getHours()).padStart(2, '0');
        const byDay = (binsByTagDay[l.tag_id] ??= {});
        (byDay[date] ??= new Set<string>()).add(hour);
      }
    }
    const tagHours: Record<string, Record<string, number>> = {};
    for (const [tagId, days] of Object.entries(binsByTagDay)) {
      tagHours[tagId] = {};
      for (const [date, set] of Object.entries(days)) tagHours[tagId][date] = set.size;
    }
    setTagDayHours(tagHours);

    // Metric history over the same window (as-of lookup), plus latest overall value per metric.
    const metricNames = Array.from(new Set(list.filter((c) => c.type === 'objective' && c.metric_name).map((c) => c.metric_name as string)));
    const metricPoints: Record<string, { date: string; value: number }[]> = {};
    const metricCarryIn: Record<string, number | null> = {};
    if (metricNames.length > 0) {
      const [{ data: mh }, latest, before] = await Promise.all([
        supabase.from('metrics').select('name, value, recorded_at').in('name', metricNames).gte('recorded_at', sinceIso).order('recorded_at', { ascending: true }).limit(5000),
        Promise.all(metricNames.map(async (name) => {
          const { data } = await supabase.from('metrics').select('value').eq('name', name).order('recorded_at', { ascending: false }).limit(1);
          const v = (data?.[0] as { value: number | null } | undefined)?.value ?? null;
          return [name, v] as const;
        })),
        Promise.all(metricNames.map(async (name) => {
          // Seed for days before the window: last observation before it (LOCF).
          const { data } = await supabase.from('metrics').select('value').eq('name', name).lt('recorded_at', sinceIso).order('recorded_at', { ascending: false }).limit(1);
          const v = (data?.[0] as { value: number | null } | undefined)?.value ?? null;
          return [name, v] as const;
        })),
      ]);
      for (const m of (mh ?? []) as MetricRow[]) {
        if (m.value == null) continue;
        (metricPoints[m.name] ??= []).push({ date: toLocalDateString(new Date(m.recorded_at)), value: m.value });
      }
      for (const [name, v] of before) metricCarryIn[name] = v;
      setMetricLatest(Object.fromEntries(latest));
    } else {
      setMetricLatest({});
    }

    // Last observation carried forward: newest value on/before the given date.
    const valueAsOf = (name: string, date: string): number | null => {
      const pts = metricPoints[name] ?? [];
      let lo = 0;
      let hi = pts.length - 1;
      let found: number | null = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (pts[mid].date <= date) { found = pts[mid].value; lo = mid + 1; }
        else hi = mid - 1;
      }
      return found ?? metricCarryIn[name] ?? null;
    };

    // Fill/refresh daily history. Recompute outcomes so LOCF corrections apply to stored rows,
    // but keep the target snapshot recorded on the original day.
    const existingMap = new Map(((hist ?? []) as CommitmentHistory[]).map((h) => [`${h.commitment_id}|${h.date}`, h]));
    const t = today();
    const rows: CommitmentHistory[] = [];
    for (const c of list) {
      const start = c.starts_on && c.starts_on > sinceStr ? c.starts_on : sinceStr;
      let date = start;
      let guard = 0;
      while (date <= t && guard < HISTORY_DAYS + 1) {
        const key = `${c.id}|${date}`;
        const prev = existingMap.get(key);
        const row = evaluateDay(c, date, tagHours, valueAsOf);
        const changed = !prev
          || date === t
          || prev.outcome !== row.outcome
          || prev.metric_value !== row.metric_value
          || prev.progress_minutes !== row.progress_minutes;
        if (changed) {
          rows.push({
            ...row,
            // Preserve the target snapshot recorded on that day.
            target_minutes: prev ? prev.target_minutes : row.target_minutes,
            target_value: prev ? prev.target_value : row.target_value,
            range_min: prev ? prev.range_min : row.range_min,
            range_max: prev ? prev.range_max : row.range_max,
            id: `${c.id}-${date}`,
            user_id: userId,
            created_at: prev?.created_at ?? new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        date = shiftDate(date, 1);
        guard++;
      }
    }
    if (rows.length > 0) {
      const payload = rows.map((r) => ({
        user_id: r.user_id,
        commitment_id: r.commitment_id,
        date: r.date,
        kind: r.kind,
        outcome: r.outcome,
        metric_value: r.metric_value,
        progress_minutes: r.progress_minutes,
        target_minutes: r.target_minutes,
        target_value: r.target_value,
        range_min: r.range_min,
        range_max: r.range_max,
        updated_at: r.updated_at,
      }));
      const { error } = await supabase
        .from('commitment_history')
        .upsert(payload, { onConflict: 'commitment_id,date' });
      if (error) console.error('commitment_history upsert:', error.message);
      else {
        const map = new Map<string, CommitmentHistory>();
        for (const h of (hist ?? []) as CommitmentHistory[]) map.set(`${h.commitment_id}|${h.date}`, h);
        for (const r of rows) {
          const prev = map.get(`${r.commitment_id}|${r.date}`);
          map.set(`${r.commitment_id}|${r.date}`, { ...(prev ?? r), ...r, id: prev?.id ?? r.id, created_at: prev?.created_at ?? r.created_at });
        }
        setHistory(Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date)));
      }
    }

    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function addCommitment(input: Omit<CommitmentInsert, 'user_id'>) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase.from('commitments').insert({ ...input, user_id: userData.user.id }).select().single();
    if (error) { console.error('addCommitment:', error.message); return null; }
    if (data) {
      setCommitments((prev) => [data as Commitment, ...prev]);
      track('commitment.create');
    }
    return (data as Commitment) ?? null;
  }

  async function updateCommitment(id: string, patch: CommitmentUpdate) {
    const before = commitments.find((c) => c.id === id);
    const { data, error } = await supabase.from('commitments').update(patch).eq('id', id).select().single();
    if (error) { console.error('updateCommitment:', error.message); return null; }

    // Record a revision (how the commitment changed over time).
    if (before && data) {
      const after = data as Commitment;
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const field of REVISION_FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
        const from = before[field];
        const to = after[field];
        if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
      }
      if (Object.keys(changes).length > 0) {
        const { data: userData } = await supabase.auth.getUser();
        if (userData.user) {
          const { data: rev } = await supabase
            .from('commitment_revisions')
            .insert({ user_id: userData.user.id, commitment_id: id, changes })
            .select()
            .single();
          if (rev) setRevisions((prev) => [rev as CommitmentRevision, ...prev]);
        }
      }
    }

    if (data) {
      setCommitments((prev) => prev.map((c) => (c.id === id ? (data as Commitment) : c)));
      track('commitment.edit');
    }
    return (data as Commitment) ?? null;
  }

  async function removeCommitment(id: string) {
    await supabase.from('commitments').delete().eq('id', id);
    setCommitments((prev) => prev.filter((c) => c.id !== id));
    setTimeLogs((prev) => prev.filter((l) => l.commitment_id !== id));
    setHistory((prev) => prev.filter((h) => h.commitment_id !== id));
    setRevisions((prev) => prev.filter((r) => r.commitment_id !== id));
  }

  async function logTime() {
    // Deprecated: time allocation is now computed from tagged event hour-bins.
    return null;
  }

  function hoursForPeriod(c: Commitment): number {
    if (!c.tag_id) return 0;
    const byDay = tagDayHours[c.tag_id] ?? {};
    const t = today();
    if (c.period === 'day') return byDay[t] ?? 0;
    let total = 0;
    for (let i = 0; i < 7; i++) total += byDay[shiftDate(t, -i)] ?? 0;
    return total;
  }

  function objectiveStatus(c: Commitment): CommitmentOutcome {
    const v = c.metric_name ? metricLatest[c.metric_name] : null;
    if (v == null) return 'no_data';
    return evaluateObjective(c, v);
  }

  const needsReview = useMemo(() => {
    const t = today();
    return commitments.filter((c) => c.status === 'active' && ((c.review_on && c.review_on <= t) || (c.ends_on && c.ends_on <= t)));
  }, [commitments]);

  const historyByCommitment = useMemo(() => {
    const map: Record<string, CommitmentHistory[]> = {};
    for (const h of history) (map[h.commitment_id] ??= []).push(h);
    for (const k of Object.keys(map)) map[k].sort((a, b) => b.date.localeCompare(a.date));
    return map;
  }, [history]);

  const revisionsByCommitment = useMemo(() => {
    const map: Record<string, CommitmentRevision[]> = {};
    for (const r of revisions) (map[r.commitment_id] ??= []).push(r);
    for (const k of Object.keys(map)) map[k].sort((a, b) => b.changed_at.localeCompare(a.changed_at));
    return map;
  }, [revisions]);

  return {
    commitments,
    timeLogs,
    metricLatest,
    tagDayHours,
    loading,
    addCommitment,
    updateCommitment,
    removeCommitment,
    logTime,
    hoursForPeriod,
    objectiveStatus,
    needsReview,
    historyByCommitment,
    revisionsByCommitment,
    reload: load,
  };
}

function evaluateObjective(c: Commitment, v: number): CommitmentOutcome {
  if (c.direction === 'above') return c.target_value != null && v >= c.target_value ? 'satisfied' : c.target_value != null ? 'broken' : 'no_data';
  if (c.direction === 'below') return c.target_value != null && v <= c.target_value ? 'satisfied' : c.target_value != null ? 'broken' : 'no_data';
  if (c.direction === 'between') {
    if (c.range_min == null && c.range_max == null) return 'no_data';
    const min = c.range_min ?? -Infinity;
    const max = c.range_max ?? Infinity;
    return v >= min && v <= max ? 'satisfied' : 'broken';
  }
  return 'no_data';
}

function evaluateDay(
  c: Commitment,
  date: string,
  tagDayHours: Record<string, Record<string, number>>,
  valueAsOf: (name: string, date: string) => number | null,
): Omit<CommitmentHistory, 'id' | 'user_id' | 'created_at' | 'updated_at'> {
  if (c.type === 'time_allocation') {
    const byDay = c.tag_id ? tagDayHours[c.tag_id] ?? {} : {};
    let bins = byDay[date] ?? 0;
    if (c.period === 'week') {
      for (let i = 1; i < 7; i++) bins += byDay[shiftDate(date, -i)] ?? 0;
    }
    const progressMinutes = bins * 60;
    let outcome: CommitmentOutcome = 'no_data';
    if (c.tag_id && c.target_minutes != null) outcome = progressMinutes >= c.target_minutes ? 'satisfied' : 'broken';
    return {
      commitment_id: c.id,
      date,
      kind: 'time_allocation',
      outcome,
      metric_value: null,
      progress_minutes: progressMinutes,
      target_minutes: c.target_minutes,
      target_value: null,
      range_min: null,
      range_max: null,
    };
  }

  // Last observation carried forward: use the newest metric value on/before this day.
  const value = c.metric_name ? valueAsOf(c.metric_name, date) : null;
  const outcome: CommitmentOutcome = value == null ? 'no_data' : evaluateObjective(c, value);
  return {
    commitment_id: c.id,
    date,
    kind: 'objective',
    outcome,
    metric_value: value ?? null,
    progress_minutes: null,
    target_minutes: null,
    target_value: c.target_value,
    range_min: c.range_min,
    range_max: c.range_max,
  };
}
