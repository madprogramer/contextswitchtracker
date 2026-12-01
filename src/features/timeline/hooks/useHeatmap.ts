/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, toLocalDateString } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Tag } from '@/features/tags/types';

export interface HeatmapBucket {
  label: string;
}

export interface HeatmapRow {
  tag: string;
  color: string | null;
  counts: number[];
}

export interface HeatmapData {
  buckets: HeatmapBucket[];
  rows: HeatmapRow[];
  maxCount: number;
  loading: boolean;
}

function bucketsForRange(range: DateRange): { buckets: HeatmapBucket[]; bucketIndex: (d: Date) => number } {
  const now = new Date();
  if (range === 'today' || range === 'yesterday') {
    const base = new Date(now);
    if (range === 'yesterday') base.setDate(base.getDate() - 1);
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
    const buckets: HeatmapBucket[] = Array.from({ length: 24 }, (_, h) => ({ label: `${h}:00` }));
    const bucketIndex = (d: Date) => {
      if (d.getFullYear() !== start.getFullYear() || d.getMonth() !== start.getMonth() || d.getDate() !== start.getDate()) return -1;
      return d.getHours();
    };
    return { buckets, bucketIndex };
  }
  if (range === 'week') {
    // Monday..Sunday of the current week
    const d = new Date(now);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setDate(d.getDate() + diff);
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 0, 0, 0, 0);
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const buckets: HeatmapBucket[] = labels.map((l) => ({ label: l }));
    const bucketIndex = (dt: Date) => {
      const ms = dt.getTime() - start.getTime();
      const dayIdx = Math.floor(ms / (24 * 60 * 60 * 1000));
      if (dayIdx < 0 || dayIdx > 6) return -1;
      return dayIdx;
    };
    return { buckets, bucketIndex };
  }
  // lifetime: last 30 days
  const buckets: HeatmapBucket[] = [];
  const days: Date[] = [];
  for (let i = 29; i >= 0; i--) {
    const dd = new Date(now);
    dd.setDate(dd.getDate() - i);
    const s = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate(), 0, 0, 0, 0);
    days.push(s);
    buckets.push({ label: toLocalDateString(s).slice(5) });
  }
  const bucketIndex = (dt: Date) => {
    const ds = toLocalDateString(dt);
    const idx = days.findIndex((dd) => toLocalDateString(dd) === ds);
    return idx;
  };
  return { buckets, bucketIndex };
}

export function useHeatmap(range: DateRange): HeatmapData {
  const supabase = createClient();
  const bounds = getDateBounds(range);
  const [buckets, setBuckets] = useState<HeatmapBucket[]>([]);
  const [rows, setRows] = useState<HeatmapRow[]>([]);
  const [maxCount, setMaxCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { buckets: b, bucketIndex } = bucketsForRange(range);
      if (cancelled) return;
      setBuckets(b);

      // fetch events in range
      let eq = supabase.from('events').select('id, occurred_at').order('occurred_at');
      if (bounds.from) eq = eq.gte('occurred_at', bounds.from.toISOString());
      if (bounds.to) eq = eq.lte('occurred_at', bounds.to.toISOString());
      const { data: events } = await eq;
      if (cancelled) return;
      const eventIds = (events ?? []).map((e: any) => e.id);

      // fetch tags + links
      const [{ data: tags }, { data: links }] = await Promise.all([
        supabase.from('tags').select('*'),
        eventIds.length
          ? supabase.from('event_tags').select('event_id, tag_id').in('event_id', eventIds)
          : Promise.resolve({ data: [] }),
      ]);
      if (cancelled) return;

      const tagMap = new Map<string, Tag>((tags ?? []).map((t: any) => [t.id, t]));
      const eventTagIds: Record<string, string[]> = {};
      for (const l of links ?? []) {
        (eventTagIds[l.event_id] ??= []).push(l.tag_id);
      }

      // accumulate counts
      const tagNames = new Set<string>();
      const counts: Record<string, number[]> = {}; // tag -> counts
      const ensureRow = (tag: string) => {
        if (!counts[tag]) {
          counts[tag] = new Array(b.length).fill(0);
          tagNames.add(tag);
        }
      };
      for (const ev of events ?? []) {
        const idx = bucketIndex(new Date(ev.occurred_at));
        if (idx < 0) continue;
        const tids = eventTagIds[ev.id] ?? [];
        if (tids.length === 0) {
          ensureRow('__untagged__');
          counts['__untagged__'][idx]++;
        } else {
          for (const tid of tids) {
            const t = tagMap.get(tid);
            const name = t ? t.name : 'unknown';
            ensureRow(name);
            counts[name][idx]++;
          }
        }
      }

      const rows: HeatmapRow[] = [];
      for (const name of Array.from(tagNames).sort()) {
        const displayName = name === '__untagged__' ? 'untagged' : name;
        const tagObj = (tags ?? []).find((t: any) => t.name === name);
        rows.push({ tag: displayName, color: tagObj?.color ?? null, counts: counts[name] });
      }
      // move untagged to end
      const untaggedIdx = rows.findIndex((r) => r.tag === 'untagged');
      if (untaggedIdx >= 0) {
        const [r] = rows.splice(untaggedIdx, 1);
        rows.push(r);
      }

      const max = rows.reduce((m, r) => Math.max(m, ...r.counts), 0);
      setRows(rows);
      setMaxCount(max);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [range, supabase, bounds.from, bounds.to]);

  return { buckets, rows, maxCount, loading };
}
