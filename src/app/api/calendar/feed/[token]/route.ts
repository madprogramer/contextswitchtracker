import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function formatICSDateUTC(date: Date) {
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function formatICSDateLocal(date: Date) {
  return (
    date.getFullYear().toString() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}

function formatDateOnly(date: Date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function escapeICS(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function vevent(opts: { uid: string; title: string; description?: string | null; start: string; end?: string; allDay?: boolean }) {
  const start = new Date(opts.start);
  const end = opts.end ? new Date(opts.end) : new Date(start.getTime() + 30 * 60 * 1000);
  const lines = ['BEGIN:VEVENT', `UID:${escapeICS(opts.uid)}`, `DTSTAMP:${formatICSDateUTC(new Date())}`];
  if (opts.allDay) {
    const endDate = new Date(start);
    endDate.setDate(endDate.getDate() + 1);
    lines.push(`DTSTART;VALUE=DATE:${formatDateOnly(start)}`);
    lines.push(`DTEND;VALUE=DATE:${formatDateOnly(endDate)}`);
  } else {
    lines.push(`DTSTART:${formatICSDateLocal(start)}`);
    lines.push(`DTEND:${formatICSDateLocal(end)}`);
  }
  lines.push(`SUMMARY:${escapeICS(opts.title)}`);
  if (opts.description) lines.push(`DESCRIPTION:${escapeICS(opts.description)}`);
  lines.push('END:VEVENT');
  return lines;
}

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 16) {
    return new NextResponse('Not found', { status: 404 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return new NextResponse('Calendar feed is not configured', { status: 503 });
  }

  const { data: feed } = await admin
    .from('calendar_feeds')
    .select('*')
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();

  if (!feed) {
    return new NextResponse('Not found', { status: 404 });
  }

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Context Switch Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Context Switch Tracker',
  ];

  const userId = feed.user_id as string;

  if (feed.include_events) {
    const { data: events } = await admin
      .from('events')
      .select('id,title,notes,occurred_at')
      .eq('user_id', userId)
      .order('occurred_at', { ascending: false })
      .limit(500);
    for (const e of events ?? []) {
      lines.push(...vevent({
        uid: `cst-event-${e.id}@contextswitchtracker`,
        title: e.title as string,
        description: (e.notes as string | null) ?? null,
        start: e.occurred_at as string,
        end: new Date(new Date(e.occurred_at as string).getTime() + 30 * 60 * 1000).toISOString(),
      }));
    }
  }

  if (feed.include_tasks) {
    const { data: tasks } = await admin
      .from('tasks')
      .select('id,uid,title,notes,due_at,priority,status,percent_complete,completed_at,sequence,created_at,source_event_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(500);
    for (const t of tasks ?? []) {
      const todo: string[] = ['BEGIN:VTODO', `UID:${escapeICS((t.uid as string) || `cst-task-${t.id}@contextswitchtracker`)}`];
      todo.push(`DTSTAMP:${formatICSDateUTC(new Date())}`);
      todo.push(`SEQUENCE:${(t.sequence as number | null) ?? 0}`);
      todo.push(`SUMMARY:${escapeICS(t.title as string)}`);
      if (t.notes) todo.push(`DESCRIPTION:${escapeICS(t.notes as string)}`);
      if (t.due_at) todo.push(`DUE:${formatICSDateUTC(new Date(t.due_at as string))}`);
      if (t.completed_at) todo.push(`COMPLETED:${formatICSDateUTC(new Date(t.completed_at as string))}`);
      if (t.priority != null && (t.priority as number) > 0) todo.push(`PRIORITY:${t.priority}`);
      todo.push(`STATUS:${(t.status as string | null) ?? (t.completed_at ? 'COMPLETED' : 'NEEDS-ACTION')}`);
      if (t.percent_complete != null) todo.push(`PERCENT-COMPLETE:${t.percent_complete}`);
      if (t.source_event_id) todo.push(`X-CST-SOURCE-EVENT:${escapeICS(t.source_event_id as string)}`);
      todo.push('END:VTODO');
      lines.push(...todo);
    }
  }

  if (feed.include_interruptions) {
    const { data: interruptions } = await admin
      .from('interruptions')
      .select('id,title,notes,occurred_at')
      .eq('user_id', userId)
      .order('occurred_at', { ascending: false })
      .limit(500);
    for (const i of interruptions ?? []) {
      lines.push(...vevent({
        uid: `cst-interruption-${i.id}@contextswitchtracker`,
        title: `[Interruption] ${i.title as string}`,
        description: (i.notes as string | null) ?? null,
        start: i.occurred_at as string,
        end: new Date(new Date(i.occurred_at as string).getTime() + 15 * 60 * 1000).toISOString(),
      }));
    }
  }

  lines.push('END:VCALENDAR');
  const body = lines.join('\r\n') + '\r\n';

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="contextswitchtracker.ics"',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
