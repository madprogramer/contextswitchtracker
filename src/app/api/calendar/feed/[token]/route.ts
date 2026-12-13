import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss, tokenFingerprint } from '@/lib/server/token-endpoint';
import { feedWindow, icsResponse, loadFeedItems, unavailable } from '@/lib/server/calendar-feed';
import { deriveEventEnds, scheduleToICS } from '@/lib/utils/schedule';

export const dynamic = 'force-dynamic';

const SCOPE = 'calendar-feed';

/** Personal feed: full detail, meant for the owner's own calendar apps (not for sharing). */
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
    .select('*') // `*`: tolerate optional columns (time_zone) before their migration is pushed
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();

  if (!feed) {
    recordTokenMiss(req, SCOPE);
    return new NextResponse('Not found', { status: 404 });
  }

  const { items, errors } = await loadFeedItems(admin, feed.user_id as string, feedWindow(req), {
    events: !!feed.include_events,
    tasks: !!feed.include_tasks,
    interruptions: !!feed.include_interruptions,
  });
  if (errors.length > 0) {
    console.error(`[${SCOPE}] query failed token=${tokenFingerprint(token)}: ${errors.join('; ')}`);
    return unavailable();
  }

  const timeZone = typeof (feed as Record<string, unknown>).time_zone === 'string' ? ((feed as Record<string, unknown>).time_zone as string) : null;
  const withEnds = deriveEventEnds(items, timeZone ?? 'UTC');
  const body = scheduleToICS(withEnds, { name: 'Context Switch Tracker', refreshMinutes: 15, timeZone });
  return icsResponse(req, body, withEnds, 'contextswitchtracker.ics');
}
