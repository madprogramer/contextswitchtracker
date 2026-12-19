/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Interruption } from '../types';
import { track } from '@/lib/telemetry/client';

export function useInterruptions(range: DateRange = 'today') {
  const supabase = createClient();
  const [items, setItems] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const submittingRef = useRef(false);

  const load = useCallback(async () => {
    const bounds = getDateBounds(range);
    let q = supabase.from('interruptions').select('*').order('occurred_at', { ascending: false }).limit(200);
    if (bounds.from) q = q.gte('occurred_at', bounds.from.toISOString());
    if (bounds.to) q = q.lte('occurred_at', bounds.to.toISOString());
    const { data } = await q;
    setItems((data ?? []) as Interruption[]);
    setLoading(false);
  }, [supabase, range]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || !title.trim()) return;
    submittingRef.current = true;
    const saved = title;
    setTitle('');
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setTitle(saved); return; }
      const { data } = await supabase
        .from('interruptions')
        .insert({ user_id: userData.user.id, title: saved.trim(), occurred_at: new Date().toISOString() })
        .select()
        .single();
      if (data) {
        setItems((prev) => [data as Interruption, ...prev]);
        track('timeline.interruption.create');
      } else setTitle(saved);
    } catch {
      setTitle(saved);
    } finally {
      submittingRef.current = false;
    }
  }

  async function toggleResolved(item: Interruption) {
    const resolved_at = item.resolved_at ? null : new Date().toISOString();
    const { data } = await supabase
      .from('interruptions')
      .update({ resolved_at })
      .eq('id', item.id)
      .select()
      .single();
    if (data) setItems((prev) => prev.map((x) => (x.id === item.id ? (data as Interruption) : x)));
  }

  async function remove(id: string) {
    await supabase.from('interruptions').delete().eq('id', id);
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  return { items, title, setTitle, loading, add, toggleResolved, remove, formatDateTime };
}
