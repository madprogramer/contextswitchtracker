/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { isPrivacyLevel, type PrivacyLevel } from '@/lib/utils/schedule';
import { track } from '@/lib/telemetry/client';
import type { FeatureName } from '@/lib/telemetry/features';

/** Day traffic lights for [from, to] (`YYYY-MM-DD`, local dates). Missing days are green (full). */
export function useDayPrivacy(from: string, to: string, options?: { feature?: FeatureName }) {
  const feature: FeatureName = options?.feature ?? 'calendar.day_light.set';
  const supabase = createClient();
  const [levels, setLevels] = useState<Map<string, PrivacyLevel>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('day_privacy').select('date,level').gte('date', from).lte('date', to);
    const next = new Map<string, PrivacyLevel>();
    for (const row of (data ?? []) as { date: string; level: unknown }[]) {
      if (isPrivacyLevel(row.level)) next.set(row.date, row.level);
    }
    setLevels(next);
    // Table not created yet (migration pending) = no lights set, which is accurate (all green).
    // Any other error is surfaced so callers can fail closed.
    const missing = !!err && /schema cache|does not exist/i.test(err.message);
    setMigrationPending(missing);
    setError(err && !missing ? err.message : null);
    setLoading(false);
  }, [supabase, from, to]);

  useEffect(() => { void load(); }, [load]);

  async function setDayLevel(date: string, level: PrivacyLevel) {
    if (migrationPending) {
      setError('Day lights need the privacy migration: run `supabase db push`.');
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const prev = levels;
    setLevels((m) => {
      const next = new Map(m);
      if (level === 'full') next.delete(date);
      else next.set(date, level);
      return next;
    });
    const { error: err } = level === 'full'
      ? await supabase.from('day_privacy').delete().eq('user_id', userData.user.id).eq('date', date)
      : await supabase.from('day_privacy').upsert({ user_id: userData.user.id, date, level }, { onConflict: 'user_id,date' });
    if (err) {
      console.error('setDayLevel:', err.message);
      setError(err.message);
      setLevels(prev);
    } else {
      track(feature);
    }
  }

  const levelFor = (date: string): PrivacyLevel => levels.get(date) ?? 'full';

  return { levels, levelFor, setDayLevel, loading, error, migrationPending, reload: load };
}
