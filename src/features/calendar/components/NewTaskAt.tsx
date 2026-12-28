'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { createClient } from '@/lib/supabase/client';
import { insertTask } from '@/features/tasks/api';
import { EMPTY_FIELD, fieldToStored, parseQuickTask } from '@/features/tasks/scheduleFields';
import {
  EVENT_RECURRENCES,
  EVENT_RECURRENCE_LABELS,
  type EventKind,
  type EventRecurrence,
  type PrivacyLevel,
} from '@/lib/utils/schedule';
import { insertCalendarEvent } from '../api';
import { track } from '@/lib/telemetry/client';

export type NewEntryKind = 'task' | Exclude<EventKind, 'log'>;

const ENTRY_KINDS: { value: NewEntryKind; label: string }[] = [
  { value: 'task', label: 'Task' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'key_date', label: 'Key date' },
];

/**
 * Creates a task, appointment or key date from a calendar slot. Tasks use the
 * existing quick-add syntax (`!high`, `due:fri`) and slot override; calendar
 * entries get start/end/all-day, location, recurrence, notes and privacy.
 */
export function NewTaskAt({ date, time, initialKind = 'task', onClose, onCreated }: {
  date: string;
  time: string | null;
  initialKind?: NewEntryKind;
  onClose: () => void;
  onCreated: () => void;
}) {
  const supabase = createClient();
  const [kind, setKind] = useState<NewEntryKind>(initialKind);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [allDay, setAllDay] = useState(!time);
  const [startDate, setStartDate] = useState(date);
  const [startTime, setStartTime] = useState(time ?? '');
  const [end, setEnd] = useState(EMPTY_FIELD);
  const [location, setLocation] = useState('');
  const [recurrence, setRecurrence] = useState<EventRecurrence | ''>('');
  const [privacy, setPrivacy] = useState<PrivacyLevel>('full');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createTask(e: React.FormEvent) {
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

  async function createEntry(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) { setError('Add a title.'); return; }
    if (!startDate) { setError('Pick a start date.'); return; }
    let occurredAt: string | null;
    let endsAt: string | null = null;
    if (allDay) {
      occurredAt = fieldToStored({ date: startDate, time: '' }, 'start').iso;
      if (end.date) endsAt = fieldToStored({ date: end.date, time: '' }, 'due').iso;
      if (end.date && end.date < startDate) { setError('End date cannot be before the start date.'); return; }
    } else {
      if (!startTime) { setError('Pick a start time, or tick All day.'); return; }
      if (end.date && !end.time) { setError('Pick an end time or clear the end date.'); return; }
      if (!end.date && end.time) { setError('Pick an end date or clear the end time.'); return; }
      occurredAt = fieldToStored({ date: startDate, time: startTime }, 'start').iso;
      if (end.date) endsAt = fieldToStored(end, 'due').iso;
      if (endsAt && (!occurredAt || Date.parse(endsAt) <= Date.parse(occurredAt))) {
        setError('End must be after start.'); return;
      }
    }
    if (!occurredAt) { setError('Invalid start date.'); return; }
    setBusy(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setBusy(false); return; }
    const { error: err } = await insertCalendarEvent(supabase, userData.user.id, {
      title: title.trim(),
      notes: notes.trim() || null,
      kind: kind === 'key_date' ? 'key_date' : 'appointment',
      occurred_at: occurredAt,
      ends_at: endsAt,
      all_day: allDay,
      location: location.trim() || null,
      recurrence: recurrence || null,
      privacy,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    track('calendar.event.create');
    onCreated();
  }

  const when = new Date(`${date}T${time ?? '00:00'}:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const isTask = kind === 'task';

  return (
    <form onSubmit={isTask ? createTask : createEntry} className="rounded border border-black bg-white p-3 space-y-2 shadow-sm" aria-label="New calendar entry">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-gray-600">
          New {isTask ? 'task' : kind === 'key_date' ? 'key date' : 'appointment'}{' '}
          {isTask ? (time ? `starting ${when} ${time}` : `due ${when}`) : `on ${when}${!allDay && startTime ? ` ${startTime}` : ''}`}
        </p>
        <select
          className="ml-auto rounded border px-1.5 py-0.5 text-xs"
          value={kind}
          onChange={(e) => setKind(e.target.value as NewEntryKind)}
          aria-label="New entry category"
          title="Create a task, appointment or key date"
        >
          {ENTRY_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
      </div>

      {isTask ? (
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
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              className="flex-1 min-w-[160px] rounded border px-2 py-1 text-sm"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
              placeholder={kind === 'key_date' ? 'Key date title (e.g. Renewal deadline)' : 'Appointment title'}
              autoFocus
              aria-label="New calendar entry title"
            />
            <TrafficLight value={privacy} onChange={setPrivacy} label="Shared as" showText />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex items-center gap-1 text-xs text-gray-600">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
              />
              All day
            </label>
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              Start
              <input type="date" className="rounded border px-2 py-1 text-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start date" />
              {!allDay && (
                <input type="time" className="rounded border px-2 py-1 text-sm" value={startTime} onChange={(e) => setStartTime(e.target.value)} aria-label="Start time" />
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              End (optional)
              <input type="date" className="rounded border px-2 py-1 text-sm" value={end.date} onChange={(e) => setEnd({ date: e.target.value, time: e.target.value ? end.time : '' })} aria-label="End date (optional)" />
              {!allDay && (
                <input type="time" className="rounded border px-2 py-1 text-sm disabled:opacity-40" value={end.time} disabled={!end.date} onChange={(e) => setEnd({ ...end, time: e.target.value })} aria-label="End time (optional)" />
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="flex-1 min-w-[140px] rounded border px-2 py-1 text-sm"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location (optional)"
              aria-label="Location"
            />
            <select
              className="rounded border px-2 py-1 text-sm"
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as EventRecurrence | '')}
              aria-label="Recurrence"
            >
              <option value="">Does not repeat</option>
              {EVENT_RECURRENCES.map((r) => <option key={r} value={r}>{EVENT_RECURRENCE_LABELS[r]}</option>)}
            </select>
          </div>
          <textarea
            className="w-full rounded border px-2 py-1 text-sm"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            aria-label="Notes"
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !title.trim()}>Add</Button>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        </>
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
    </form>
  );
}
