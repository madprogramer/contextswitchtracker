'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type Interruption = Database['public']['Tables']['interruptions']['Row'];

export default function InterruptionsPage() {
  const supabase = createClient();
  const [items, setItems] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase
        .from('interruptions')
        .select('*')
        .order('occurred_at', { ascending: false })
        .limit(100);
      if (active) {
        setItems(data ?? []);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [supabase]);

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
      setItems((prev) => [data, ...prev]);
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
    if (data) setItems((prev) => prev.map((x) => (x.id === item.id ? data : x)));
  }

  async function remove(id: string) {
    await supabase.from('interruptions').delete().eq('id', id);
    setItems((prev) => prev.filter((x) => x.id !== id));
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Interruptions</h1>
      <form onSubmit={add} className="flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New interruption"
          className="flex-1 rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-black px-3 py-2 text-white">
          Add now
        </button>
      </form>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <span className="text-xs text-gray-500">{new Date(i.occurred_at).toLocaleString()}</span>
            <span>{i.title}</span>
            <button onClick={() => toggleResolved(i)} className="text-sm underline">
              {i.resolved_at ? 'reopen' : 'resolve'}
            </button>
            <button onClick={() => remove(i.id)} className="text-sm text-red-600">
              delete
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="text-gray-500">No interruptions.</li>}
      </ul>
    </div>
  );
}
