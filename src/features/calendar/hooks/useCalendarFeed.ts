/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';

export type CalendarFeed = {
  id: string;
  user_id: string;
  token: string;
  enabled: boolean;
  include_events: boolean;
  include_tasks: boolean;
  include_interruptions: boolean;
  /** Added by migration 20261213170000; absent until it is pushed. */
  time_zone?: string;
  created_at: string;
  updated_at: string;
};

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function randomToken() {
  // client-side token generation for rotation; stored in DB (secret).
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function useCalendarFeed() {
  const supabase = createClient();
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setLoading(false); return; }
    const { data } = await supabase.from('calendar_feeds').select('*').eq('user_id', userData.user.id).maybeSingle();
    let row = (data as CalendarFeed | null) ?? null;
    // Keep the feed's zone in sync with the owner's browser (date-only tasks publish the right date).
    const tz = browserTimeZone();
    if (row && 'time_zone' in row && row.time_zone !== tz) {
      const { data: updated } = await supabase.from('calendar_feeds').update({ time_zone: tz }).eq('id', row.id).select().single();
      if (updated) row = updated as CalendarFeed;
    }
    setFeed(row);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function createFeed() {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('calendar_feeds')
      .insert({ user_id: userData.user.id })
      // time_zone is synced on the next load (tolerates the column not existing yet)
      .select()
      .single();
    if (error) { console.error('createFeed:', error.message); return null; }
    setFeed(data as CalendarFeed);
    track('share.personal_feed.create');
    return data as CalendarFeed;
  }

  async function updateFeed(patch: Partial<Pick<CalendarFeed, 'enabled' | 'include_events' | 'include_tasks' | 'include_interruptions'>>) {
    if (!feed) return null;
    const { data, error } = await supabase.from('calendar_feeds').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', feed.id).select().single();
    if (error) { console.error('updateFeed:', error.message); return null; }
    setFeed(data as CalendarFeed);
    return data as CalendarFeed;
  }

  async function rotateToken() {
    if (!feed) return null;
    const token = randomToken();
    const { data, error } = await supabase.from('calendar_feeds').update({ token, updated_at: new Date().toISOString() }).eq('id', feed.id).select().single();
    if (error) { console.error('rotateToken:', error.message); return null; }
    setFeed(data as CalendarFeed);
    track('share.personal_feed.rotate');
    return data as CalendarFeed;
  }

  return { feed, loading, createFeed, updateFeed, rotateToken, reload: load };
}
