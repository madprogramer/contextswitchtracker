'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { insertTask } from '@/features/tasks/api';
import { fieldToStored, parseQuickTask } from '@/features/tasks/scheduleFields';
import { track } from '@/lib/telemetry/client';

/**
 * Creates a task from a calendar slot. With a time it becomes a task starting
 * then; without, a date-only task due that day. Quick-add syntax still works
 * (`!high`, `due:fri`) and overrides the slot.
 */
export function NewTaskAt({ date, time, onClose, onCreated }: {
  date: string;
  time: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const supabase = createClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseQuickTask(text);
    if (!parsed.title || busy) return;
    setBusy(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setBusy(false); return; }
    const slotStart = time ? fieldToStored({ date, time }, 'start') : { iso: null, allDay: false };
    const slotDue = time ? { iso: null, allDay: false } : fieldToStored({ date, time: '' }, 'due');
    const start = parsed.start.date ? fieldToStored(parsed.start, 'start') : slotStart;
    const due = parsed.due.date ? fieldToStored(parsed.due, 'due') : slotDue;
    const { error: err } = await insertTask(supabase, userData.user.id, {
      title: parsed.title,
      dtstart_at: start.iso,
      dtstart_all_day: start.allDay,
      due_at: due.iso,
      due_all_day: due.allDay,
      priority: parsed.priority,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    track('calendar.task.quick_create');
    onCreated();
  }

  const when = new Date(`${date}T${time ?? '00:00'}:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <form onSubmit={create} className="rounded border border-black bg-white p-3 space-y-2 shadow-sm" aria-label="New task">
      <p className="text-xs text-gray-600">New task {time ? `starting ${when} ${time}` : `due ${when}`}</p>
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 rounded border px-2 py-1 text-sm"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
          placeholder="Title (optional: !high, due:fri@17)"
          autoFocus
          aria-label="New task title"
        />
        <Button type="submit" disabled={busy || !text.trim()}>Add</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </form>
  );
}
