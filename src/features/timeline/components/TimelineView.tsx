'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useTimeline } from '../hooks/useTimeline';

export function TimelineView() {
  const [range, setRange] = useState<DateRange>('today');
  const [text, setText] = useState('');
  const { entries, loading, addEvent, addInterruption, removeEvent, formatDateTime } = useTimeline(range);

  async function handleEvent() {
    await addEvent(text);
    setText('');
  }

  async function handleInterruption() {
    await addInterruption(text);
    setText('');
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void handleInterruption();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleEvent();
    }
    // Shift+Enter falls through to default newline insertion.
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>

      <div className="flex flex-col gap-2">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Type here… Enter = event, Ctrl/Cmd+Enter = interruption, Shift+Enter = new line"
        />
        <div className="flex gap-2">
          <Button type="button" onClick={handleEvent}>Add event (Enter)</Button>
          <Button type="button" variant="ghost" onClick={handleInterruption}>Add interruption (Ctrl/Cmd+Enter)</Button>
        </div>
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
