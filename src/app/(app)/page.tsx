/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from '@/lib/supabase/server';

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const date = today();

  const [{ data: goals }, { data: events }, { data: interruptions }] = await Promise.all([
    supabase.from('goals').select('*').eq('date', date).order('position'),
    supabase
      .from('events')
      .select('*')
      .gte('occurred_at', `${date}T00:00:00Z`)
      .lt('occurred_at', `${date}T23:59:59.999Z`)
      .order('occurred_at'),
    supabase
      .from('interruptions')
      .select('*')
      .gte('occurred_at', `${date}T00:00:00Z`)
      .lt('occurred_at', `${date}T23:59:59.999Z`)
      .order('occurred_at'),
  ]);

  const done = goals?.filter((g: any) => g.done).length ?? 0;
  const total = goals?.length ?? 0;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Today {date}</h1>

      <section>
        <h2 className="text-lg font-medium">Goals ({done}/{total})</h2>
        <ul className="mt-2 space-y-1">
          {(goals ?? []).map((g: any) => (
            <li key={g.id} className="flex items-center gap-2">
              <span className={g.done ? 'line-through text-gray-400' : ''}>{g.title}</span>
            </li>
          ))}
          {total === 0 && <li className="text-gray-500">No goals yet.</li>}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Timeline ({events?.length ?? 0} events)</h2>
        <ul className="mt-2 space-y-1">
          {(events ?? []).map((e: any) => (
            <li key={e.id} className="text-sm">
              {new Date(e.occurred_at).toLocaleTimeString()} — {e.title}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Interruptions ({interruptions?.length ?? 0})</h2>
        <ul className="mt-2 space-y-1">
          {(interruptions ?? []).map((i: any) => (
            <li key={i.id} className="text-sm">
              {new Date(i.occurred_at).toLocaleTimeString()} — {i.title}
              {i.resolved_at ? ' (resolved)' : ''}
            </li>
          ))}
        </ul>
      </section>

      <p className="text-sm text-gray-500">
        Manage details on Goals, Timeline, and Interruptions pages.
      </p>
    </div>
  );
}
