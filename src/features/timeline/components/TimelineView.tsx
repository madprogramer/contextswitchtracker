'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useTimeline } from '../hooks/useTimeline';

export function TimelineView() {
  const [range, setRange] = useState<DateRange>('today');
  const [interruptionTitle, setInterruptionTitle] = useState('');
  const { entries, title, setTitle, loading, addEvent, addInterruption, removeEvent, formatDateTime } = useTimeline(range);

  async function handleAddInterruption(e: React.FormEvent) {
    e.preventDefault();
    await addInterruption(interruptionTitle);
    setInterruptionTitle('');
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>

      <div className="space-y-3">
        <form onSubmit={addEvent} className="flex flex-col gap-2">
          <Textarea
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New event marker"
          />
          <Button type="submit" className="self-start">Add event</Button>
        </form>
        <form onSubmit={handleAddInterruption} className="flex flex-col gap-2">
          <Textarea
            value={interruptionTitle}
            onChange={(e) => setInterruptionTitle(e.target.value)}
            placeholder="New interruption (invades current context)"
          />
          <Button type="submit" variant="ghost" className="self-start">Add interruption</Button>
        </form>
      </div>

      <ul className="space-y-2">
        {entries.map((entry) =>
          entry.kind === 'event' ? (
            <li key={`e-${entry.item.id}`} className="flex items-center gap-2 border-l-2 border-black pl-2">
              <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
              <span>{entry.item.title}</span>
              <Button variant="danger" onClick={() => removeEvent(entry.item.id)} className="ml-auto">
                delete
              </Button>
            </li>
          ) : (
            <li key={`i-${entry.item.id}`} className="flex items-center gap-2 border-l-2 border-orange-500 pl-2">
              <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
              <span>{entry.item.title}</span>
              <span className="text-xs text-orange-600">
                interruption{entry.item.resolved_at ? ' (resolved)' : ''}
              </span>
            </li>
          ),
        )}
        {entries.length === 0 && <li className="text-gray-500">No entries.</li>}
      </ul>
    </div>
  );
}
