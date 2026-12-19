/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';

export type ExportToken = {
  id: string;
  user_id: string;
  token: string;
  enabled: boolean;
  created_at: string;
  rotated_at: string | null;
};

function newToken() {
  return `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`;
}

export function useExportToken() {
  const supabase = createClient();
  const [token, setToken] = useState<ExportToken | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const { data } = await supabase
      .from('export_tokens')
      .select('*')
      .eq('user_id', userData.user.id)
      .maybeSingle();
    setToken((data as ExportToken | null) ?? null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createToken() {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('export_tokens')
      .insert({ user_id: userData.user.id, token: newToken() })
      .select()
      .single();
    if (error) {
      console.error('createToken:', error.message);
      return null;
    }
    setToken(data as ExportToken);
    track('data.export_token.create');
    return data as ExportToken;
  }

  async function updateToken(patch: Partial<Pick<ExportToken, 'enabled'>>) {
    if (!token) return;
    const { data, error } = await supabase
      .from('export_tokens')
      .update(patch)
      .eq('id', token.id)
      .select()
      .single();
    if (!error && data) setToken(data as ExportToken);
  }

  async function rotateToken() {
    if (!token) return;
    const { data, error } = await supabase
      .from('export_tokens')
      .update({ token: newToken(), rotated_at: new Date().toISOString() })
      .eq('id', token.id)
      .select()
      .single();
    if (!error && data) {
      setToken(data as ExportToken);
      track('data.export_token.rotate');
    }
  }

  return { token, loading, createToken, updateToken, rotateToken };
}
