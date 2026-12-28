import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss, requestOrigin, tokenFingerprint } from '@/lib/server/token-endpoint';
import { attachShareAttachmentLinks } from '@/lib/server/share-attachments';
import { feedWindow, icsResponse, loadDayLevels, loadFeedItems, loadSharingPreferences, unavailable } from '@/lib/server/calendar-feed';
import { applyPrivacy, deriveEventEnds, expandRecurringEvents, isPrivacyLevel, scheduleToICS } from '@/lib/utils/schedule';

export const dynamic = 'force-dynamic';

const SCOPE = 'calendar-share';
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Share link for another person/calendar. Every item is reduced to the least
 * transparent of: the link's level × the day's traffic light × the task's light.
 */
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
    return new NextResponse('Calendar sharing is not configured', { status: 503 });
  }

  const { data: share } = await admin
    .from('calendar_shares')
    .select('id,user_id,name,level,include_events,include_tasks,include_interruptions,time_zone,last_accessed_at')
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();

  if (!share) {
    recordTokenMiss(req, SCOPE);
    return new NextResponse('Not found', { status: 404 });
  }

  const userId = share.user_id as string;
  const window = feedWindow(req);
  const [{ items, errors }, { dayLevels, error: dayError }, sharing] = await Promise.all([
    loadFeedItems(
      admin,
      userId,
      window,
      { events: !!share.include_events, tasks: !!share.include_tasks, interruptions: !!share.include_interruptions },
      { withPrivacy: true },
    ),
    loadDayLevels(admin, userId, window),
    loadSharingPreferences(admin, userId),
  ]);
  if (dayError) errors.push(dayError);
  if (sharing.error) errors.push(sharing.error);
  if (errors.length > 0) {
    // Fail closed: without the lights we can't know what may be shown.
    console.error(`[${SCOPE}] query failed token=${tokenFingerprint(token)}: ${errors.join('; ')}`);
    return unavailable();
  }

  const shareTimeZone = (share.time_zone as string) || 'UTC';
  // Expand recurring entries inside the feed window instead of emitting RRULE:
  // every occurrence must be checked against the day lights we actually loaded,
  // otherwise an occurrence beyond the window could bypass a red/yellow day.
  const expanded = expandRecurringEvents(items, window.since, window.until, shareTimeZone);
  const redacted = applyPrivacy(deriveEventEnds(expanded, shareTimeZone), {
    linkLevel: isPrivacyLevel(share.level) ? share.level : 'busy',
    dayLevels,
    timeZone: shareTimeZone,
    uidSalt: share.id as string,
    ownerLabel: sharing.preferences.displayName,
    mergeWindowMinutes: sharing.preferences.mergeWindowMinutes,
  });
  const withAttachments = await attachShareAttachmentLinks(admin, {
    userId,
    shareToken: token,
    origin: requestOrigin(req),
    items: redacted,
  });
  if (withAttachments.error) {
    // Attachments are additive: a failed lookup must not take the schedule down or leak anything.
    console.error(`[${SCOPE}] attachment query failed token=${tokenFingerprint(token)}: ${withAttachments.error}`);
  }

  // "Last used" for the owner, at most once an hour.
  const last = share.last_accessed_at ? Date.parse(share.last_accessed_at as string) : 0;
  if (Date.now() - last > TOUCH_INTERVAL_MS) {
    await admin.from('calendar_shares').update({ last_accessed_at: new Date().toISOString() }).eq('id', share.id as string);
  }

  // The owner's link name stays private; recipients see a generic calendar name.
  const body = scheduleToICS(withAttachments.items, {
    name: 'Shared schedule',
    refreshMinutes: 15,
    includeNotes: true,
    timeZone: shareTimeZone,
  });
  return icsResponse(req, body, withAttachments.items, 'shared-schedule.ics');
}
