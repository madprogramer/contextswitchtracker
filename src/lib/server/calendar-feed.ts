// Server-only helpers shared by the personal feed and share-link routes.
import { NextResponse } from 'next/server';
import type { createAdminClient } from '@/lib/supabase/admin';
import { weakEtag } from './token-endpoint';
import {
  EVENT_COLUMNS,
  INTERRUPTION_COLUMNS,
  FEED_WINDOW,
  MERGE_WINDOW_MINUTES,
  clampMergeWindowMinutes,
  eventFromRow,
  isPrivacyLevel,
  logicalScheduleItems,
  taskFromRow,
  type PrivacyLevel,
  type ScheduleItem,
} from '@/lib/utils/schedule';
import { dependencyFromRow, taskIcsRelations, type TaskDependency } from '@/lib/utils/taskDependencies';

type Admin = ReturnType<typeof createAdminClient>;

const DAY_MS = 86400000;
const ROW_LIMIT = 2000;

function clampDays(raw: string | null, fallback: number, max: number) {
  if (raw === null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(Math.floor(n), max);
}

export function feedWindow(req: Request) {
  const url = new URL(req.url);
  const pastDays = clampDays(url.searchParams.get('past'), FEED_WINDOW.pastDefault, FEED_WINDOW.pastMax);
  const futureDays = clampDays(url.searchParams.get('future'), FEED_WINDOW.futureDefault, FEED_WINDOW.futureMax);
  const now = Date.now();
  return {
    since: new Date(now - pastDays * DAY_MS).toISOString(),
    until: new Date(now + futureDays * DAY_MS).toISOString(),
  };
}

export type FeedSources = { events: boolean; tasks: boolean; interruptions: boolean };

/**
 * Loads the schedule for one user and window. Open tasks are always included,
 * closed tasks only if updated inside the window.
 */
export async function loadFeedItems(
  admin: Admin,
  userId: string,
  window: { since: string; until: string },
  sources: FeedSources,
  opts: { withPrivacy?: boolean } = {},
): Promise<{ items: ScheduleItem[]; errors: string[] }> {
  const { since, until } = window;
  const errors: string[] = [];
  // `*` so optional columns from not-yet-pushed migrations (all-day flags) don't take feeds down.
  // Share links additionally require the privacy column and fail closed without it (checked below).
  const taskColumns = '*';

  const events = async () => {
    // Overlapping window (multi-day entries with ends_at) plus recurring masters
    // (which may start before the window but still have occurrences inside it).
    const [overlapping, recurring] = await Promise.all([
      admin
        .from('events')
        .select(EVENT_COLUMNS)
        .eq('user_id', userId)
        .lte('occurred_at', until)
        .or(`ends_at.gte.${since},occurred_at.gte.${since}`)
        .order('occurred_at', { ascending: true })
        .limit(ROW_LIMIT),
      admin
        .from('events')
        .select(EVENT_COLUMNS)
        .eq('user_id', userId)
        .not('recurrence', 'is', null)
        .lte('occurred_at', until)
        .order('occurred_at', { ascending: true })
        .limit(ROW_LIMIT),
    ]);
    if (overlapping.error) errors.push(`events: ${overlapping.error.message}`);
    if (recurring.error) errors.push(`events: ${recurring.error.message}`);
    const rows = new Map<string, Record<string, unknown>>();
    for (const row of [...(overlapping.data ?? []), ...(recurring.data ?? [])] as Record<string, unknown>[]) {
      rows.set(String(row.id), row);
    }
    if (opts.withPrivacy && Array.from(rows.values()).some((r) => !('privacy' in r))) {
      errors.push('events: privacy column missing (migration not applied)');
    }
    return Array.from(rows.values()).map((row) => eventFromRow(row, 'event'));
  };

  const interruptions = async () => {
    const { data, error } = await admin
      .from('interruptions')
      .select(INTERRUPTION_COLUMNS)
      .eq('user_id', userId)
      .gte('occurred_at', since)
      .lte('occurred_at', until)
      .order('occurred_at', { ascending: true })
      .limit(ROW_LIMIT);
    if (error) errors.push(`interruptions: ${error.message}`);
    return (data ?? []).map((row) => eventFromRow(row as unknown as Record<string, unknown>, 'interruption'));
  };

  const tasks = async () => {
    const [open, closed, dependencies] = await Promise.all([
      admin
        .from('tasks')
        .select(taskColumns)
        .eq('user_id', userId)
        .is('archived_at', null)
        .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
        .order('due_at', { ascending: true, nullsFirst: false })
        .limit(ROW_LIMIT),
      admin
        .from('tasks')
        .select(taskColumns)
        .eq('user_id', userId)
        .is('archived_at', null)
        .in('status', ['COMPLETED', 'CANCELLED'])
        // Explicit durable close moment, not mutable `updated_at`.
        .gte('closed_at', since)
        .order('closed_at', { ascending: false })
        .limit(ROW_LIMIT),
      admin
        .from('task_dependencies')
        .select('*')
        .eq('user_id', userId)
        .limit(5000),
    ]);
    if (open.error) errors.push(`tasks: ${open.error.message}`);
    if (closed.error) errors.push(`tasks: ${closed.error.message}`);
    if (dependencies.error) errors.push(`task_dependencies: ${dependencies.error.message}`);
    const rows = [...(open.data ?? []), ...(closed.data ?? [])] as Record<string, unknown>[];
    if (opts.withPrivacy && rows.some((r) => !('privacy' in r))) errors.push('tasks: privacy column missing (migration not applied)');
    const scheduleTasks = rows.map((row) => taskFromRow(row as unknown as Record<string, unknown>));
    const uidByTaskId = new Map(scheduleTasks.map((task) => [task.id, task.uid]));
    const edges = ((dependencies.data ?? []) as Record<string, unknown>[]).map(dependencyFromRow) as TaskDependency[];
    for (const task of scheduleTasks) {
      const related = taskIcsRelations(task.id, edges, uidByTaskId);
      if (related.length > 0) task.related = related;
    }
    return scheduleTasks;
  };

  const parts = await Promise.all([
    sources.events ? events() : Promise.resolve([]),
    sources.tasks ? tasks() : Promise.resolve([]),
    sources.interruptions ? interruptions() : Promise.resolve([]),
  ]);
  // Linked task ↔ event pairs coalesce to one logical feed item; archived tasks
  // stay hidden while their converted events remain. Storage is untouched.
  return { items: logicalScheduleItems(parts.flat()), errors };
}

export async function loadDayLevels(
  admin: Admin,
  userId: string,
  window: { since: string; until: string },
): Promise<{ dayLevels: Map<string, PrivacyLevel>; error: string | null }> {
  // Pad by a day each side: the window is UTC, day lights are in the owner's zone.
  const from = new Date(Date.parse(window.since) - DAY_MS).toISOString().slice(0, 10);
  const to = new Date(Date.parse(window.until) + DAY_MS).toISOString().slice(0, 10);
  const { data, error } = await admin
    .from('day_privacy')
    .select('date,level')
    .eq('user_id', userId)
    .gte('date', from)
    .lte('date', to);
  const dayLevels = new Map<string, PrivacyLevel>();
  for (const row of (data ?? []) as { date: string; level: unknown }[]) {
    if (isPrivacyLevel(row.level)) dayLevels.set(row.date, row.level);
  }
  return { dayLevels, error: error ? `day_privacy: ${error.message}` : null };
}


export type SharingPreferences = {
  displayName: string;
  mergeWindowMinutes: number;
};

/**
 * Loads the owner's sharing identity/privacy preferences stored in `user_settings`.
 * Missing row/name falls back to the login email local-part and the default merge window.
 */
export async function loadSharingPreferences(
  admin: Admin,
  userId: string,
): Promise<{ preferences: SharingPreferences; error: string | null }> {
  const fallback: SharingPreferences = {
    displayName: 'Me',
    mergeWindowMinutes: MERGE_WINDOW_MINUTES.default,
  };
  const { data, error } = await admin
    .from('user_settings')
    .select('display_name, merge_window_minutes')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { preferences: fallback, error: `user_settings: ${error.message}` };
  const row = data as { display_name?: unknown; merge_window_minutes?: unknown } | null;
  let displayName = typeof row?.display_name === 'string' ? row.display_name.trim() : '';
  if (!displayName) {
    try {
      const { data: authData } = await admin.auth.admin.getUserById(userId);
      const email = authData.user?.email ?? '';
      displayName = email.split('@')[0]?.trim() ?? '';
    } catch {
      // fall through to the generic label
    }
  }
  return {
    preferences: {
      displayName: displayName || fallback.displayName,
      mergeWindowMinutes: clampMergeWindowMinutes(row?.merge_window_minutes ?? MERGE_WINDOW_MINUTES.default),
    },
    error: null,
  };
}

export function unavailable() {
  // Never publish a partial calendar: subscribers would delete the missing items.
  return new NextResponse('Calendar feed temporarily unavailable', {
    status: 503,
    headers: { 'Retry-After': '300', 'Cache-Control': 'no-store' },
  });
}

/** text/calendar response with ETag/304 and Last-Modified. */
export function icsResponse(req: Request, body: string, items: ScheduleItem[], filename: string) {
  const etag = weakEtag(body);
  const lastModified = items.reduce((max, item) => {
    const t = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);

  const headers: Record<string, string> = {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': `inline; filename="${filename}"`,
    // Private (secret URL), but allow conditional revalidation via ETag.
    'Cache-Control': 'private, no-cache',
    ETag: etag,
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  };
  if (lastModified > 0) headers['Last-Modified'] = new Date(lastModified).toUTCString();

  const ifNoneMatch = req.headers.get('if-none-match');
  if (ifNoneMatch && ifNoneMatch.split(',').map((s) => s.trim()).includes(etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(body, { status: 200, headers });
}
