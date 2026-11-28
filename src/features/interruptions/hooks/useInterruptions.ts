/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { formatDateTime } from '@/lib/utils/date';
import type { Interruption } from '../types';

export function useInterruptions() {
  const supabase = createClient();
  const [items, setItems] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('interruptions')
      .select('*')
      .order('occurred_at', { ascending: false })
      .limit(100);
    setItems((data ?? []) as Interruption[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('interruptions')
      .insert({ user_id: userData.user.id, title: title.trim(), occurred_at: new Date().toISOString() })
      .select()
      .single();
    if (data) {
      setItems((prev) => [data as Interruption, ...prev]);
      setTitle('');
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
