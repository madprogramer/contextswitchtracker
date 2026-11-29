'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import { toLocalDateTimeInput, fromLocalDateTimeInput } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import { useTimeline } from '../hooks/useTimeline';

export function TimelineView() {
  const [range, setRange] = useState<DateRange>('today');
  const [text, setText] = useState('');
  const { entries, loading, addEvent, addInterruption, removeEvent, updateEvent, updateInterruption, formatDateTime } = useTimeline(range);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOccurredAt, setEditOccurredAt] = useState('');

  function startEdit(key: string, title: string, occurredAt: string) {
    setEditingKey(key);
    setEditTitle(title);
    setEditOccurredAt(toLocalDateTimeInput(occurredAt));
  }

  async function saveEdit(kind: 'event' | 'interruption', id: string) {
    const iso = fromLocalDateTimeInput(editOccurredAt);
    if (kind === 'event') await updateEvent(id, editTitle, iso);
    else await updateInterruption(id, editTitle, iso);
    setEditingKey(null);
  }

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
        {entries.map((entry) => {
          const key = `${entry.kind}-${entry.item.id}`;
          const isEditing = editingKey === key;
          if (isEditing) {
            return (
              <li key={key} className="border rounded p-2 space-y-2">
                <Textarea
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
                <input
                  type="datetime-local"
                  value={editOccurredAt}
                  onChange={(e) => setEditOccurredAt(e.target.value)}
                  className="rounded border px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={() => saveEdit(entry.kind, entry.item.id)}>Save</Button>
                  <Button type="button" variant="ghost" onClick={() => setEditingKey(null)}>Cancel</Button>
                </div>
              </li>
            );
          }
          return (
            <li
              key={key}
              className={`flex items-center gap-2 border-l-2 pl-2 ${
                entry.kind === 'event' ? 'border-black' : 'border-orange-500'
              }`}
            >
              <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
              <span>{entry.item.title}</span>
              {entry.kind === 'interruption' && entry.item.resolved_at ? (
                <span className="text-xs text-orange-600">(resolved)</span>
              ) : null}
              <Button variant="ghost" onClick={() => startEdit(key, entry.item.title, entry.item.occurred_at)} className="ml-auto">
                edit
              </Button>
              {entry.kind === 'event' ? (
                <Button variant="danger" onClick={() => removeEvent(entry.item.id)}>
                  delete
                </Button>
              ) : null}
            </li>
          );
        })}
        {entries.length === 0 && <li className="text-gray-500">No entries.</li>}
      </ul>
    </div>
  );
}
