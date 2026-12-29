'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { createClient } from '@/lib/supabase/client';
import type { ScheduleTask } from '@/lib/utils/schedule';
import { setTaskCompleted, updateTaskFields } from '@/features/tasks/api';
import { DateTimeInput } from '@/features/tasks/components/DateTimeInput';
import { fieldToStored, storedToField } from '@/features/tasks/scheduleFields';
import { track } from '@/lib/telemetry/client';

/** Small editor for a task picked in the calendar: title, start/due (with time), light, done. */
export function TaskQuickEdit({ task, onClose, onSaved, onMoveToEvent, timeTracker, attachments }: {
  task: ScheduleTask;
  onClose: () => void;
  onSaved: () => void;
  /** Move/convert this task to a calendar entry (appointment) and remove the task. */
  onMoveToEvent?: () => void | Promise<void>;
  /** Time-tracking controls shown inside the editor (opened from Agenda or Week). */
  timeTracker?: ReactNode;
  /** Attachment controls (moved with the task when converting to an event). */
  attachments?: ReactNode;
}) {
  const supabase = createClient();
  const [title, setTitle] = useState(task.title);
  const [start, setStart] = useState(storedToField(task.dtstart, task.dtstartAllDay, 'start'));
  const [due, setDue] = useState(storedToField(task.due, task.dueAllDay, 'due'));
  const [privacy, setPrivacy] = useState(task.privacy ?? 'full');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = task.status === 'COMPLETED' || task.status === 'CANCELLED';

  async function save() {
    if (!title.trim()) return;
    setBusy(true);
    const s = fieldToStored(start, 'start');
    const d = fieldToStored(due, 'due');
    const { error: err } = await updateTaskFields(supabase, { id: task.id, sequence: task.sequence ?? 0 }, {
      title: title.trim(),
      dtstart_at: s.iso,
      dtstart_all_day: s.allDay,
      due_at: d.iso,
      due_all_day: d.allDay,
      privacy,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    track('calendar.task.edit');
    onSaved();
  }

  async function toggleDone() {
    setBusy(true);
    const { error: err } = await setTaskCompleted(supabase, { id: task.id, sequence: task.sequence ?? 0 }, !done);
    setBusy(false);
    if (err) { setError(err.message); return; }
    if (!done) track('task.complete');
    onSaved();
  }

  return (
    <div className="rounded border border-black bg-white p-3 space-y-2 shadow-sm" role="dialog" aria-label={`Edit task ${task.title}`}>
      <div className="flex items-center gap-2">
        <input
          className="flex-1 rounded border px-2 py-1 text-sm font-medium"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') onClose(); }}
          aria-label="Task title"
          autoFocus
        />
        <TrafficLight value={privacy} onChange={setPrivacy} label="Shared as" showText />
      </div>
      <div className="flex flex-wrap gap-2">
        <DateTimeInput label="Start" value={start} onChange={setStart} />
        <DateTimeInput label="Due" value={due} onChange={setDue} />
      </div>
      {task.notes && <p className="text-xs text-gray-600 whitespace-pre-wrap line-clamp-4">{task.notes}</p>}
      {attachments}
      {timeTracker}
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void save()} disabled={busy || !title.trim()}>Save</Button>
        <Button type="button" variant="ghost" onClick={() => void toggleDone()} disabled={busy}>{done ? 'Reopen' : 'Mark done'}</Button>
        {onMoveToEvent && (
          <Button type="button" variant="ghost" onClick={() => void onMoveToEvent()} disabled={busy} title="Create a linked calendar entry and archive this task (keeps notes, attachments and outcome history)">
            Convert to event
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
        <Link href="/tasks" className="ml-auto text-xs underline">Open Tasks</Link>
      </div>
    </div>
  );
}
