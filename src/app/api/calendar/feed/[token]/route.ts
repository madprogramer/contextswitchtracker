import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss, tokenFingerprint, weakEtag } from '@/lib/server/token-endpoint';
import {
  EVENT_COLUMNS,
  FEED_WINDOW,
  TASK_COLUMNS,
  eventFromRow,
  scheduleToICS,
  taskFromRow,
  type ScheduleItem,
} from '@/lib/utils/schedule';

export const dynamic = 'force-dynamic';

const SCOPE = 'calendar-feed';
const DAY_MS = 86400000;

const ROW_LIMIT = 2000;
const REFRESH_MINUTES = 15;

function clampDays(raw: string | null, fallback: number, max: number) {
  if (raw === null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(Math.floor(n), max);
}

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 16) {
    return new NextResponse('Not found', { status: 404 });
  }

  const limited = guardTokenRequest(req, SCOPE, token);
  if (limited) return limited;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return new NextResponse('Calendar feed is not configured', { status: 503 });
  }

  const { data: feed } = await admin
    .from('calendar_feeds')
    .select('user_id,include_events,include_tasks,include_interruptions')
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();

  if (!feed) {
    recordTokenMiss(req, SCOPE);
    return new NextResponse('Not found', { status: 404 });
  }

  const url = new URL(req.url);
  const pastDays = clampDays(url.searchParams.get('past'), FEED_WINDOW.pastDefault, FEED_WINDOW.pastMax);
  const futureDays = clampDays(url.searchParams.get('future'), FEED_WINDOW.futureDefault, FEED_WINDOW.futureMax);
  const now = Date.now();
  const since = new Date(now - pastDays * DAY_MS).toISOString();
  const until = new Date(now + futureDays * DAY_MS).toISOString();
  const userId = feed.user_id as string;

  const items: ScheduleItem[] = [];
  const errors: string[] = [];

  const timed = async (table: 'events' | 'interruptions') => {
    const { data, error } = await admin
      .from(table)
      .select(EVENT_COLUMNS)
      .eq('user_id', userId)
      .gte('occurred_at', since)
      .lte('occurred_at', until)
      .order('occurred_at', { ascending: true })
      .limit(ROW_LIMIT);
    if (error) errors.push(`${table}: ${error.message}`);
    return (data ?? []).map((row) => eventFromRow(row as Record<string, unknown>, table === 'events' ? 'event' : 'interruption'));
  };

  const tasks = async () => {
    // Open tasks are always published (they are what people need to know about),
    // closed ones only if they changed inside the window.
    const [open, closed] = await Promise.all([
      admin
        .from('tasks')
        .select(TASK_COLUMNS)
        .eq('user_id', userId)
        .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
        .order('due_at', { ascending: true, nullsFirst: false })
        .limit(ROW_LIMIT),
      admin
        .from('tasks')
        .select(TASK_COLUMNS)
        .eq('user_id', userId)
        .in('status', ['COMPLETED', 'CANCELLED'])
        .gte('updated_at', since)
        .order('updated_at', { ascending: false })
        .limit(ROW_LIMIT),
    ]);
    if (open.error) errors.push(`tasks: ${open.error.message}`);
    if (closed.error) errors.push(`tasks: ${closed.error.message}`);
    return [...(open.data ?? []), ...(closed.data ?? [])].map((row) => taskFromRow(row as Record<string, unknown>));
  };

  const parts = await Promise.all([
    feed.include_events ? timed('events') : Promise.resolve([]),
    feed.include_tasks ? tasks() : Promise.resolve([]),
    feed.include_interruptions ? timed('interruptions') : Promise.resolve([]),
  ]);
  for (const part of parts) items.push(...part);

  if (errors.length > 0) {
    // Don't publish a partial calendar: subscribers would delete the missing items.
    console.error(`[${SCOPE}] query failed token=${tokenFingerprint(token)}: ${errors.join('; ')}`);
    return new NextResponse('Calendar feed temporarily unavailable', {
      status: 503,
      headers: { 'Retry-After': '300', 'Cache-Control': 'no-store' },
    });
  }

  const body = scheduleToICS(items, {
    name: 'Context Switch Tracker',
    refreshMinutes: REFRESH_MINUTES,
  });

  const etag = weakEtag(body);
  const lastModified = items.reduce((max, item) => {
    const t = item.updatedAt ? Date.parse(item.updatedAt) : 0;
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);

  const headers: Record<string, string> = {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="contextswitchtracker.ics"',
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
