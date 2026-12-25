/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { MERGE_WINDOW_MINUTES, clampMergeWindowMinutes } from '@/lib/utils/schedule';

export type SharingSettings = {
  displayName: string;
  mergeWindowMinutes: number;
};

const SETTINGS_UPDATED_EVENT = 'cst:sharing-settings-updated';

export function looksLikeMissingSharingSettings(message: string) {
  return /display_name|merge_window_minutes|user_settings|schema cache|does not exist/i.test(message);
}

/**
 * Per-user sharing identity/privacy preferences stored in `user_settings` (#32):
 * display name used as title prefix, and yellow/red event-merge window (15–60 min).
 * Falls back to the login email local-part / 30 min when the row or name is empty.
 */
export function useSharingSettings() {
  const supabase = createClient();
  const [settings, setSettings] = useState<SharingSettings | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    const user = userData.user;
    if (userError || !user) {
      setUserId(null);
      setSettings(null);
      setError(userError?.message ?? 'Not signed in.');
      setLoading(false);
      return;
    }
    setUserId(user.id);
    const fallbackName = user.email?.split('@')[0]?.trim() || 'Me';
    const { data, error: loadError } = await supabase
      .from('user_settings')
      .select('display_name, merge_window_minutes')
      .eq('user_id', user.id)
      .maybeSingle();
    if (loadError) {
      setSettings(null);
      setError(loadError.message);
      setLoading(false);
      return;
    }
    const row = data as { display_name?: string | null; merge_window_minutes?: number | null } | null;
    const stored = typeof row?.display_name === 'string' ? row.display_name.trim() : '';
    setSettings({
      displayName: stored || fallbackName,
      mergeWindowMinutes: clampMergeWindowMinutes(row?.merge_window_minutes ?? MERGE_WINDOW_MINUTES.default),
    });
    setError(null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onUpdated = (event: Event) => {
      const next = (event as CustomEvent<SharingSettings>).detail;
      if (next && typeof next.displayName === 'string' && typeof next.mergeWindowMinutes === 'number') {
        setSettings(next);
      }
    };
    window.addEventListener(SETTINGS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, onUpdated);
  }, []);

  async function save(next: SharingSettings): Promise<boolean> {
    if (!userId) {
      setError('Not signed in.');
      return false;
    }
    const payload = {
      user_id: userId,
      display_name: next.displayName.trim().slice(0, 80),
      merge_window_minutes: clampMergeWindowMinutes(next.mergeWindowMinutes),
    };
    const { error: saveError } = await supabase
      .from('user_settings')
      .upsert(payload, { onConflict: 'user_id' });
    if (saveError) {
      setError(saveError.message);
      return false;
    }
    const saved: SharingSettings = {
      displayName: payload.display_name,
      mergeWindowMinutes: payload.merge_window_minutes,
    };
    setSettings(saved);
    window.dispatchEvent(new CustomEvent<SharingSettings>(SETTINGS_UPDATED_EVENT, { detail: saved }));
    setError(null);
    return true;
  }

  return { settings, loading, error, save, reload: load };
}
