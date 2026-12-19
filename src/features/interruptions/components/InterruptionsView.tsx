'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useInterruptions } from '../hooks/useInterruptions';
import { usePageView } from '@/features/telemetry/usePageView';

export function InterruptionsView() {
  usePageView('page.interruptions');
  const [range, setRange] = useState<DateRange>('today');
  const { items, title, setTitle, loading, add, toggleResolved, remove, formatDateTime } = useInterruptions(range);

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Interruptions</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>
      <form onSubmit={add} className="flex flex-col gap-2">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New interruption"
        />
        <Button type="submit" className="self-start">Add now</Button>
      </form>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <span className="text-xs text-gray-500">{formatDateTime(i.occurred_at)}</span>
            <span>{i.title}</span>
            <Button variant="ghost" onClick={() => toggleResolved(i)}>
              {i.resolved_at ? 'reopen' : 'resolve'}
            </Button>
            <Button variant="danger" onClick={() => remove(i.id)}>
              delete
            </Button>
          </li>
        ))}
        {items.length === 0 && <li className="text-gray-500">No interruptions.</li>}
      </ul>
    </div>
  );
}
