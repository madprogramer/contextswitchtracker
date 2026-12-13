import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { parseICS } from '@/lib/utils/ics-parse';

export const dynamic = 'force-dynamic';

function isAllowedUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: subs } = await supabase
    .from('calendar_subscriptions')
    .select('id,name,url,enabled,color,last_fetched_at')
    .eq('enabled', true)
    .order('created_at', { ascending: true });

  // Optional ?from=&to= (ISO) for the calendar view; default: yesterday .. +60 days. Max span 400 days.
  const now = new Date();
  const url = new URL(req.url);
  const parsedFrom = Date.parse(url.searchParams.get('from') ?? '');
  const parsedTo = Date.parse(url.searchParams.get('to') ?? '');
  const from = new Date(Number.isFinite(parsedFrom) ? parsedFrom : now.getTime() - 24 * 60 * 60 * 1000);
  let to = new Date(Number.isFinite(parsedTo) ? parsedTo : now.getTime() + 60 * 24 * 60 * 60 * 1000);
  const MAX_SPAN = 400 * 24 * 60 * 60 * 1000;
  if (to.getTime() < from.getTime()) to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
  if (to.getTime() - from.getTime() > MAX_SPAN) to = new Date(from.getTime() + MAX_SPAN);
  const defaultTimeZone = url.searchParams.get('tz') ?? 'UTC';

  const results: Array<{ subscriptionId: string; name: string; color: string | null; events: ReturnType<typeof parseICS>; error?: string }> = [];

  for (const sub of subs ?? []) {
    const url = sub.url as string;
    if (!isAllowedUrl(url)) {
      results.push({ subscriptionId: sub.id as string, name: sub.name as string, color: (sub.color as string | null) ?? null, events: [], error: 'Invalid URL (only http/https allowed)' });
      continue;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store', headers: { 'User-Agent': 'ContextSwitchTracker/1.0' } });
      clearTimeout(timeout);
      if (!res.ok) {
        results.push({ subscriptionId: sub.id as string, name: sub.name as string, color: (sub.color as string | null) ?? null, events: [], error: `Fetch failed (${res.status})` });
        continue;
      }
      const text = await res.text();
      // Recurring events are expanded inside the window; floating times use the viewer's zone.
      const parsed = parseICS(text, sub.name as string, { from, to, defaultTimeZone }).slice(0, 1000);
      results.push({ subscriptionId: sub.id as string, name: sub.name as string, color: (sub.color as string | null) ?? null, events: parsed });
      await supabase.from('calendar_subscriptions').update({ last_fetched_at: new Date().toISOString() }).eq('id', sub.id as string);
    } catch (err) {
      results.push({ subscriptionId: sub.id as string, name: sub.name as string, color: (sub.color as string | null) ?? null, events: [], error: err instanceof Error ? err.message : 'Fetch failed' });
    }
  }

  return NextResponse.json({ subscriptions: results, fetchedAt: new Date().toISOString() });
}
