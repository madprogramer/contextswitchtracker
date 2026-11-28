'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type Goal = Database['public']['Tables']['goals']['Row'];

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function GoalsPage() {
  const supabase = createClient();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const date = today();

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase
        .from('goals')
        .select('*')
        .eq('date', date)
        .order('position');
      if (active) {
        setGoals(data ?? []);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [supabase, date]);

  async function addGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('goals')
      .insert({ user_id: userData.user.id, date, title: title.trim(), position: goals.length })
      .select()
      .single();
    if (data) {
      setGoals((g) => [...g, data]);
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
    if (data) setGoals((g) => g.map((x) => (x.id === goal.id ? data : x)));
  }

  async function remove(id: string) {
    await supabase.from('goals').delete().eq('id', id);
    setGoals((g) => g.filter((x) => x.id !== id));
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Goals — {date}</h1>
      <form onSubmit={addGoal} className="flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New goal"
          className="flex-1 rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-black px-3 py-2 text-white">
          Add
        </button>
      </form>
      <ul className="space-y-2">
        {goals.map((g) => (
          <li key={g.id} className="flex items-center gap-2">
            <input type="checkbox" checked={g.done} onChange={() => toggle(g)} />
            <span className={g.done ? 'line-through text-gray-400' : ''}>{g.title}</span>
            <button onClick={() => remove(g.id)} className="ml-auto text-sm text-red-600">
              delete
            </button>
          </li>
        ))}
        {goals.length === 0 && <li className="text-gray-500">No goals.</li>}
      </ul>
    </div>
  );
}
