/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, isCustomRange, toLocalDateString } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Tag } from '@/features/tags/types';

export interface HeatmapBucket {
  label: string;
}

export interface HeatmapRow {
  tag: string;
  color: string | null;
  /** Number of events per bucket. */
  counts: number[];
  /** Characters entered (title + notes) per bucket. */
  chars: number[];
}

export interface HeatmapData {
  buckets: HeatmapBucket[];
  rows: HeatmapRow[];
  maxCount: number;
  maxChars: number;
  loading: boolean;
}

/** Characters entered for an event: title + notes, trimmed. Proxy for writing density. */
export function eventChars(ev: { title?: string | null; notes?: string | null }): number {
  return (ev.title ?? '').trim().length + (ev.notes ?? '').trim().length;
}

function dailyBuckets(days: Date[]): { buckets: HeatmapBucket[]; bucketIndex: (d: Date) => number } {
  const norm = days.map((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()));
  return {
    buckets: norm.map((d) => ({ label: toLocalDateString(d).slice(5) })),
    bucketIndex: (dt: Date) => norm.findIndex((dd) => dd.getFullYear() === dt.getFullYear() && dd.getMonth() === dt.getMonth() && dd.getDate() === dt.getDate()),
  };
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
  if (range === 'last7') {
    const days: Date[] = [];
    for (let i = 6; i >= 0; i--) { const dd = new Date(now); dd.setDate(dd.getDate() - i); days.push(dd); }
    return dailyBuckets(days);
  }
  if (range === 'last30') {
    const days: Date[] = [];
    for (let i = 29; i >= 0; i--) { const dd = new Date(now); dd.setDate(dd.getDate() - i); days.push(dd); }
    return dailyBuckets(days);
  }
  if (isCustomRange(range)) {
    const from = new Date(range.from + 'T00:00:00');
    const to = new Date(range.to + 'T00:00:00');
    const spanDays = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1);
    if (spanDays <= 2) {
      const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
      const totalHours = spanDays * 24;
      return {
        buckets: Array.from({ length: totalHours }, (_, h) => ({ label: `${h % 24}:00` })),
        bucketIndex: (dt: Date) => {
          const idx = Math.floor((dt.getTime() - start.getTime()) / 3600000);
          return idx >= 0 && idx < totalHours ? idx : -1;
        },
      };
    }
    const days: Date[] = [];
    for (let d = new Date(from.getFullYear(), from.getMonth(), from.getDate()); d <= to; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    return dailyBuckets(days.slice(0, 62));
  }
  // lifetime: last 30 days
  const days: Date[] = [];
  for (let i = 29; i >= 0; i--) { const dd = new Date(now); dd.setDate(dd.getDate() - i); days.push(dd); }
  return dailyBuckets(days);
}

export function useHeatmap(range: DateRange): HeatmapData {
  const supabase = createClient();
  const [buckets, setBuckets] = useState<HeatmapBucket[]>([]);
  const [rows, setRows] = useState<HeatmapRow[]>([]);
  const [maxCount, setMaxCount] = useState(0);
  const [maxChars, setMaxChars] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const bounds = getDateBounds(range);
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { buckets: b, bucketIndex } = bucketsForRange(range);
      if (cancelled) return;
      setBuckets(b);

      // fetch events in range
      // Heatmap measures timeline log activity only (not appointments/key dates).
      let eq = supabase.from('events').select('id, occurred_at, title, notes').eq('kind', 'log').order('occurred_at');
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

      // accumulate event counts and characters entered
      const tagNames = new Set<string>();
      const counts: Record<string, number[]> = {}; // tag -> event counts
      const chars: Record<string, number[]> = {}; // tag -> characters entered
      const ensureRow = (tag: string) => {
        if (!counts[tag]) {
          counts[tag] = new Array(b.length).fill(0);
          chars[tag] = new Array(b.length).fill(0);
          tagNames.add(tag);
        }
      };
      for (const ev of events ?? []) {
        const idx = bucketIndex(new Date(ev.occurred_at));
        if (idx < 0) continue;
        const entered = eventChars(ev as any);
        const tids = eventTagIds[ev.id] ?? [];
        if (tids.length === 0) {
          ensureRow('__untagged__');
          counts['__untagged__'][idx]++;
          chars['__untagged__'][idx] += entered;
        } else {
          for (const tid of tids) {
            const t = tagMap.get(tid);
            const name = t ? t.name : 'unknown';
            ensureRow(name);
            counts[name][idx]++;
            chars[name][idx] += entered;
          }
        }
      }

      const rows: HeatmapRow[] = [];
      for (const name of Array.from(tagNames).sort()) {
        const displayName = name === '__untagged__' ? 'untagged' : name;
        const tagObj = (tags ?? []).find((t: any) => t.name === name);
        rows.push({ tag: displayName, color: tagObj?.color ?? null, counts: counts[name], chars: chars[name] });
      }
      // move untagged to end
      const untaggedIdx = rows.findIndex((r) => r.tag === 'untagged');
      if (untaggedIdx >= 0) {
        const [r] = rows.splice(untaggedIdx, 1);
        rows.push(r);
      }

      const max = rows.reduce((m, r) => Math.max(m, ...r.counts), 0);
      const maxC = rows.reduce((m, r) => Math.max(m, ...r.chars), 0);
      setRows(rows);
      setMaxCount(max);
      setMaxChars(maxC);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [range, supabase]);

  return { buckets, rows, maxCount, maxChars, loading };
}
