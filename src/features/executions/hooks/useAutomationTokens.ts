/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';
import {
  AUTOMATION_TOKEN_COLUMNS,
  type AutomationToken,
  type ExecutionActionResult,
} from '../types';

export function newRawToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function friendlyError(error: { message?: string } | null | undefined): string {
  const msg = error?.message ?? 'Unknown error';
  if (/automation_tokens|does not exist|schema cache/i.test(msg)) {
    return `${msg} — run \`supabase db push\` to apply the task executions migration.`;
  }
  return msg;
}

/**
 * Automation bearer tokens for machine/API ingestion. Only SHA-256 hashes are
 * stored; the raw token is shown once at creation/rotation and never fetched
 * back from the database.
 */
export function useAutomationTokens() {
  const supabase = createClient();
  const [tokens, setTokens] = useState<AutomationToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('automation_tokens')
      .select(AUTOMATION_TOKEN_COLUMNS)
      .order('created_at', { ascending: false });
    if (err) setError(friendlyError(err));
    setTokens((data ?? []) as AutomationToken[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createToken(label: string): Promise<ExecutionActionResult<{ row: AutomationToken; token: string }>> {
    const trimmed = label.trim();
    if (!trimmed) return { ok: false, error: 'Give the token a label (for example laptop or remote-ai).' };
    if (trimmed.length > 80) return { ok: false, error: 'Label must be 80 characters or fewer.' };
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return { ok: false, error: 'Not signed in' };
    const token = newRawToken();
    const token_hash = await sha256Hex(token);
    const { data, error: err } = await supabase
      .from('automation_tokens')
      .insert({ user_id: userData.user.id, label: trimmed, token_hash })
      .select(AUTOMATION_TOKEN_COLUMNS)
      .single();
    if (err) return { ok: false, error: friendlyError(err) };
    const row = data as AutomationToken;
    setTokens((prev) => [row, ...prev]);
    track('automation.token.create');
    return { ok: true, row: { row, token } };
  }

  async function rotateToken(id: string): Promise<ExecutionActionResult<{ row: AutomationToken; token: string }>> {
    const token = newRawToken();
    const token_hash = await sha256Hex(token);
    const { data, error: err } = await supabase
      .from('automation_tokens')
      .update({ token_hash, rotated_at: new Date().toISOString() })
      .eq('id', id)
      .select(AUTOMATION_TOKEN_COLUMNS)
      .single();
    if (err) return { ok: false, error: friendlyError(err) };
    const row = data as AutomationToken;
    setTokens((prev) => prev.map((t) => (t.id === id ? row : t)));
    track('automation.token.rotate');
    return { ok: true, row: { row, token } };
  }

  async function updateToken(
    id: string,
    patch: Partial<Pick<AutomationToken, 'enabled' | 'label'>>,
  ): Promise<ExecutionActionResult<AutomationToken>> {
    const update: Partial<Pick<AutomationToken, 'enabled' | 'label'>> = {};
    if (patch.enabled !== undefined) update.enabled = patch.enabled;
    if (patch.label !== undefined) {
      const trimmed = patch.label.trim();
      if (!trimmed) return { ok: false, error: 'Label cannot be empty.' };
      if (trimmed.length > 80) return { ok: false, error: 'Label must be 80 characters or fewer.' };
      update.label = trimmed;
    }
    const { data, error: err } = await supabase
      .from('automation_tokens')
      .update(update)
      .eq('id', id)
      .select(AUTOMATION_TOKEN_COLUMNS)
      .single();
    if (err) return { ok: false, error: friendlyError(err) };
    const row = data as AutomationToken;
    setTokens((prev) => prev.map((t) => (t.id === id ? row : t)));
    return { ok: true, row };
  }

  async function deleteToken(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const { error: err } = await supabase.from('automation_tokens').delete().eq('id', id);
    if (err) return { ok: false, error: friendlyError(err) };
    setTokens((prev) => prev.filter((t) => t.id !== id));
    track('automation.token.delete');
    return { ok: true };
  }

  return { tokens, loading, error, createToken, rotateToken, updateToken, deleteToken };
}
