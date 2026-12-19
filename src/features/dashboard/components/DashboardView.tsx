/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useState } from 'react';
import { DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useDashboard } from '../hooks/useDashboard';
import { UpcomingCard } from '@/features/calendar/components/UpcomingCard';
import { usePageView } from '@/features/telemetry/usePageView';

export function DashboardView() {
  usePageView('page.dashboard');
  const [range, setRange] = useState<DateRange>('today');
  const { goals, events, interruptions, loading, done, total, formatDateTime } = useDashboard(range);

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>

      <UpcomingCard />

      <section>
        <h2 className="text-lg font-medium">Goals ({done}/{total})</h2>
        <ul className="mt-2 space-y-1">
          {goals.map((g: any) => (
            <li key={g.id} className="flex items-center gap-2">
              <span className={g.status === 'done' ? 'line-through text-gray-400' : ''}>{g.title}</span>
            </li>
          ))}
          {total === 0 && <li className="text-gray-500">No goals yet.</li>}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Timeline ({events.length} events)</h2>
        <ul className="mt-2 space-y-1">
          {events.map((e: any) => (
            <li key={e.id} className="text-sm">
              {formatDateTime(e.occurred_at)} — {e.title}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-medium">Interruptions ({interruptions.length})</h2>
        <ul className="mt-2 space-y-1">
          {interruptions.map((i: any) => (
            <li key={i.id} className="text-sm">
              {formatDateTime(i.occurred_at)} — {i.title}
              {i.resolved_at ? ' (resolved)' : ''}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
