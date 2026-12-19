'use client';
/* eslint-disable react-hooks/set-state-in-effect */

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { clearPendingTelemetry, configureTelemetry, flushTelemetry, track } from '@/lib/telemetry/client';

export const TELEMETRY_MIGRATION_HINT = 'Run `supabase db push` to apply the telemetry migration (20261219150000_telemetry.sql).';

type TelemetryContextValue = {
  enabled: boolean;
  loading: boolean;
  error: string | null;
  setEnabled: (value: boolean) => Promise<boolean>;
  deleteAll: () => Promise<boolean>;
  refresh: () => Promise<void>;
};

const TelemetryContext = createContext<TelemetryContextValue | null>(null);

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export function TelemetryProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabledState] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const userId = await currentUserId();
    if (!userId) {
      configureTelemetry({ enabled: false, userId: null });
      setEnabledState(false);
      setLoading(false);
      return;
    }
    const { data, error: loadError } = await supabase
      .from('user_settings')
      .select('telemetry_enabled')
      .eq('user_id', userId)
      .maybeSingle();
    // Missing table/migration => stay off quietly; the Data page explains how to enable.
    const on = !loadError && !!data?.telemetry_enabled;
    configureTelemetry({ enabled: on, userId });
    setEnabledState(on);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const flush = () => { void flushTelemetry(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    const timer = setInterval(flush, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      clearInterval(timer);
    };
  }, []);

  const setEnabled = useCallback(async (value: boolean): Promise<boolean> => {
    setError(null);
    const supabase = createClient();
    const userId = await currentUserId();
    if (!userId) {
      setError('Not signed in.');
      return false;
    }
    const { error: saveError } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, telemetry_enabled: value }, { onConflict: 'user_id' });
    if (saveError) {
      setError(saveError.message);
      return false;
    }
    configureTelemetry({ enabled: value, userId });
    setEnabledState(value);
    if (value) track('telemetry.enabled');
    return true;
  }, []);

  const deleteAll = useCallback(async (): Promise<boolean> => {
    setError(null);
    const supabase = createClient();
    const userId = await currentUserId();
    if (!userId) {
      setError('Not signed in.');
      return false;
    }
    const { error: deleteError } = await supabase.from('telemetry_events').delete().eq('user_id', userId);
    if (deleteError) {
      setError(deleteError.message);
      return false;
    }
    clearPendingTelemetry();
    return true;
  }, []);

  return (
    <TelemetryContext.Provider value={{ enabled, loading, error, setEnabled, deleteAll, refresh }}>
      {children}
    </TelemetryContext.Provider>
  );
}

export function useTelemetry(): TelemetryContextValue {
  const ctx = useContext(TelemetryContext);
  if (!ctx) throw new Error('useTelemetry must be used inside TelemetryProvider');
  return ctx;
}
