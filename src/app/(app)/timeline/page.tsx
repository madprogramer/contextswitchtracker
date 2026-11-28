'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';

type Event = Database['public']['Tables']['events']['Row'];
type Interruption = Database['public']['Tables']['interruptions']['Row'];

type Entry =
  | { kind: 'event'; at: string; item: Event }
  | { kind: 'interruption'; at: string; item: Interruption };

export default function TimelinePage() {
  const supabase = createClient();
  const [events, setEvents] = useState<Event[]>([]);
  const [interruptions, setInterruptions] = useState<Interruption[]>([]);
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      const [{ data: e }, { data: i }] = await Promise.all([
        supabase.from('events').select('*').order('occurred_at', { ascending: false }).limit(100),
        supabase.from('interruptions').select('*').order('occurred_at', { ascending: false }).limit(100),
      ]);
      if (active) {
        setEvents(e ?? []);
        setInterruptions(i ?? []);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [supabase]);

  async function addEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data } = await supabase
      .from('events')
      .insert({ user_id: userData.user.id, title: title.trim(), occurred_at: new Date().toISOString() })
      .select()
      .single();
    if (data) {
      setEvents((prev) => [data, ...prev]);
      setTitle('');
    }
  }

  async function removeEvent(id: string) {
    await supabase.from('events').delete().eq('id', id);
    setEvents((prev) => prev.filter((x) => x.id !== id));
  }

  if (loading) return <p>Loading…</p>;

  const entries: Entry[] = [
    ...events.map((e) => ({ kind: 'event' as const, at: e.occurred_at, item: e })),
    ...interruptions.map((i) => ({ kind: 'interruption' as const, at: i.occurred_at, item: i })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Timeline</h1>
      <form onSubmit={addEvent} className="flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New event marker"
          className="flex-1 rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-black px-3 py-2 text-white">
          Add now
        </button>
      </form>
      <ul className="space-y-2">
        {entries.map((entry) =>
          entry.kind === 'event' ? (
            <li key={`e-${entry.item.id}`} className="flex items-center gap-2 border-l-2 border-black pl-2">
              <span className="text-xs text-gray-500">{new Date(entry.at).toLocaleString()}</span>
              <span>{entry.item.title}</span>
              <button onClick={() => removeEvent(entry.item.id)} className="ml-auto text-sm text-red-600">
                delete
              </button>
            </li>
          ) : (
            <li key={`i-${entry.item.id}`} className="flex items-center gap-2 border-l-2 border-orange-500 pl-2">
              <span className="text-xs text-gray-500">{new Date(entry.at).toLocaleString()}</span>
              <span>{entry.item.title}</span>
              <span className="text-xs text-orange-600">interruption{entry.item.resolved_at ? ' (resolved)' : ''}</span>
            </li>
          ),
        )}
        {entries.length === 0 && <li className="text-gray-500">No entries.</li>}
      </ul>
    </div>
  );
}
