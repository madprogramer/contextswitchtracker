/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { today } from '@/lib/utils/date';
import type { Task } from '../types';

export function useTasks() {
  const supabase = createClient();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(200);
    setTasks((data ?? []) as Task[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function addTask(title: string, sourceEventId?: string | null) {
    const t = title.trim();
    if (!t) return null;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('tasks')
      .insert({ user_id: userData.user.id, title: t, source_event_id: sourceEventId ?? null })
      .select()
      .single();
    if (error) { console.error('addTask:', error.message); return null; }
    if (data) setTasks((prev) => [data as Task, ...prev]);
    return (data as Task) ?? null;
  }

  async function toggleDone(task: Task) {
    const { data } = await supabase.from('tasks').update({ done: !task.done }).eq('id', task.id).select().single();
    if (data) setTasks((prev) => prev.map((t) => (t.id === task.id ? (data as Task) : t)));
  }

  async function updateTask(id: string, title: string) {
    const t = title.trim();
    if (!t) return null;
    const { data, error } = await supabase.from('tasks').update({ title: t }).eq('id', id).select().single();
    if (error) { console.error('updateTask:', error.message); return null; }
    if (data) setTasks((prev) => prev.map((x) => (x.id === id ? (data as Task) : x)));
    return (data as Task) ?? null;
  }

  async function removeTask(id: string) {
    await supabase.from('tasks').delete().eq('id', id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }

  async function promoteToGoal(task: Task) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    // find max position for today
    const { data: existing } = await supabase.from('goals').select('position').eq('date', today()).order('position', { ascending: false }).limit(1);
    const pos = ((existing?.[0]?.position as number | undefined) ?? -1) + 1;
    const { data, error } = await supabase
      .from('goals')
      .insert({
        user_id: userData.user.id,
        date: today(),
        title: task.title,
        status: 'pending',
        position: pos,
      })
      .select()
      .single();
    if (error) { console.error('promoteToGoal:', error.message); return null; }
    return data;
  }

  return { tasks, loading, addTask, toggleDone, updateTask, removeTask, promoteToGoal, reload: load };
}
