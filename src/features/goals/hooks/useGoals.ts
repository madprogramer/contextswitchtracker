/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, toDateInputValue, today } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Goal } from '../types';

export function useGoals(range: DateRange = 'today') {
  const supabase = createClient();
  const bounds = getDateBounds(range);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    let query = supabase.from('goals').select('*').order('position');
    if (bounds.from) query = query.gte('date', toDateInputValue(bounds.from));
    if (bounds.to) query = query.lte('date', toDateInputValue(bounds.to));
    const { data } = await query;
    setGoals((data ?? []) as Goal[]);
    setLoading(false);
  }, [supabase, bounds.from, bounds.to]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('goals')
      .insert({ user_id: userData.user.id, date: today(), title: title.trim(), position: goals.length })
      .select()
      .single();
    if (data) {
      setGoals((g) => [...g, data as Goal]);
      setTitle('');
    }
  }

  async function toggle(goal: Goal) {
    const { data } = await supabase
      .from('goals')
      .update({ done: !goal.done })
      .eq('id', goal.id)
      .select()
      .single();
    if (data) setGoals((g) => g.map((x) => (x.id === goal.id ? (data as Goal) : x)));
  }

  async function remove(id: string) {
    await supabase.from('goals').delete().eq('id', id);
    setGoals((g) => g.filter((x) => x.id !== id));
  }

  return { goals, loading, title, setTitle, addGoal, toggle, remove };
}
