/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';
import type { Database } from '@/lib/supabase/database.types';
import type { PrivacyLevel } from '@/lib/utils/schedule';

export type CalendarShare = Database['public']['Tables']['calendar_shares']['Row'];
type SharePatch = Partial<Pick<CalendarShare, 'name' | 'enabled' | 'level' | 'include_events' | 'include_tasks' | 'include_interruptions' | 'include_exif'>>;
type ShareIncludes = Pick<CalendarShare, 'include_tasks' | 'include_events' | 'include_interruptions'>;

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Share links: one per person/calendar you share with, each with its own transparency level. */
export function useCalendarShares() {
  const supabase = createClient();
  const [shares, setShares] = useState<CalendarShare[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('calendar_shares').select('*').order('created_at', { ascending: true });
    setShares((data ?? []) as CalendarShare[]);
    setError(err ? err.message : null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  function replace(row: CalendarShare) {
    setShares((prev) => prev.map((s) => (s.id === row.id ? row : s)));
  }

  async function createShare(name: string, level: PrivacyLevel, includes?: ShareIncludes) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user || !name.trim()) return null;
    const { data, error: err } = await supabase
      .from('calendar_shares')
      .insert({
        user_id: userData.user.id,
        name: name.trim(),
        level,
        time_zone: browserTimeZone(),
        ...(includes ?? {}),
      })
      .select()
      .single();
    if (err) { setError(err.message); return null; }
    setShares((prev) => [...prev, data as CalendarShare]);
    track('share.link.create');
    return data as CalendarShare;
  }

  async function updateShare(id: string, patch: SharePatch) {
    // Refresh the zone on every edit so day lights follow the owner when travelling.
    const { data, error: err } = await supabase
      .from('calendar_shares')
      .update({ ...patch, time_zone: browserTimeZone() })
      .eq('id', id)
      .select()
      .single();
    if (err) { setError(err.message); return null; }
    replace(data as CalendarShare);
    return data as CalendarShare;
  }

  async function rotateShare(id: string) {
    const { data, error: err } = await supabase
      .from('calendar_shares')
      .update({ token: randomToken(), rotated_at: new Date().toISOString(), last_accessed_at: null })
      .eq('id', id)
      .select()
      .single();
    if (err) { setError(err.message); return null; }
    replace(data as CalendarShare);
    track('share.link.rotate');
    return data as CalendarShare;
  }

  async function deleteShare(id: string) {
    const { error: err } = await supabase.from('calendar_shares').delete().eq('id', id);
    if (err) { setError(err.message); return; }
    setShares((prev) => prev.filter((s) => s.id !== id));
    track('share.link.delete');
  }

  return { shares, loading, error, createShare, updateShare, rotateShare, deleteShare };
}
