'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { createClient } from '@/lib/supabase/client';
import {
  EVENT_KINDS,
  EVENT_KIND_LABELS,
  EVENT_RECURRENCES,
  EVENT_RECURRENCE_LABELS,
  type EventKind,
  type EventRecurrence,
  type PrivacyLevel,
  type ScheduleEvent,
} from '@/lib/utils/schedule';
import { EMPTY_FIELD, fieldToStored, storedToField } from '@/features/tasks/scheduleFields';
import { DateTimeInput } from '@/features/tasks/components/DateTimeInput';
import { updateCalendarEvent } from '../api';
import { track } from '@/lib/telemetry/client';

/** Editor for a calendar entry (appointment, key date or timeline log event). */

export function EventQuickEdit({ event, onClose, onSaved, onDelete, onMoveToTask, attachments }: {
  event: ScheduleEvent;
  onClose: () => void;
  onSaved: () => void;
  onDelete: () => void | Promise<void>;
  onMoveToTask: () => void | Promise<void>;
  attachments?: ReactNode;
}) {
  const supabase = createClient();
  const initiallyAllDay = event.allDay === true;
  const [title, setTitle] = useState(event.title);
  const [kind, setKind] = useState<EventKind>(event.eventKind ?? 'log');
  const [privacy, setPrivacy] = useState<PrivacyLevel>(event.privacy ?? 'full');
  const [allDay, setAllDay] = useState(initiallyAllDay);
  const [start, setStart] = useState(storedToField(event.start, event.allDay, 'start'));
  const [end, setEnd] = useState(event.end ? storedToField(event.end, event.allDay, 'due') : EMPTY_FIELD);
  const [location, setLocation] = useState(event.location ?? '');
  const [recurrence, setRecurrence] = useState<EventRecurrence | ''>(event.recurrence ?? event.seriesRecurrence ?? '');
  const [notes, setNotes] = useState(event.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!title.trim()) return;
    setError(null);
    let occurredAt: string | null = null;
    let endsAt: string | null = null;
    if (allDay) {
      if (!start.date) { setError('Pick a start date.'); return; }
      occurredAt = fieldToStored({ date: start.date, time: '' }, 'start').iso;
      if (end.date) endsAt = fieldToStored({ date: end.date, time: '' }, 'due').iso;
    } else {
      if (!start.date || !start.time) { setError('Pick a start date and time, or tick All day.'); return; }
      if (end.date && !end.time) { setError('Pick an end time or clear the end date.'); return; }
      if (!end.date && end.time) { setError('Pick an end date or clear the end time.'); return; }
      occurredAt = fieldToStored(start, 'start').iso;
      if (end.date) endsAt = fieldToStored(end, 'due').iso;
    }
    if (!occurredAt) { setError('Invalid start date.'); return; }
    if (endsAt && Date.parse(endsAt) <= Date.parse(occurredAt)) {
      if (allDay) {
        if (end.date < start.date) { setError('End date cannot be before the start date.'); return; }
      } else {
        setError('End must be after start.'); return;
      }
    }
    setBusy(true);
    const { error: err } = await updateCalendarEvent(supabase, event.seriesId ?? event.id, {
      title: title.trim(),
      notes: notes.trim() || null,
      kind,
      occurred_at: occurredAt,
      ends_at: endsAt,
      all_day: allDay,
      location: location.trim() || null,
      recurrence: recurrence || null,
      privacy,
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    track('calendar.event.edit');
    onSaved();
  }

  return (
    <div className="rounded border border-black bg-white p-3 space-y-2 shadow-sm" role="dialog" aria-label={`Edit calendar entry ${event.title}`}>
      {event.seriesId && (
        <p className="text-xs text-amber-700">This is part of a repeating entry — saving, deleting or moving updates the whole series.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="flex-1 min-w-[180px] rounded border px-2 py-1 text-sm font-medium"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') onClose(); }}
          aria-label="Entry title"
          autoFocus
        />
        <select
          className="rounded border px-2 py-1 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as EventKind)}
          aria-label="Entry category"
          title="Category: timeline log, appointment or key date"
        >
          {EVENT_KINDS.map((k) => <option key={k} value={k}>{EVENT_KIND_LABELS[k]}</option>)}
        </select>
        <TrafficLight value={privacy} onChange={setPrivacy} label="Shared as" showText />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-1 text-xs text-gray-600">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day{allDay ? ' (end date spans multiple days)' : ''}
        </label>
        {allDay ? (
          <>
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              Start
              <input type="date" className="rounded border px-2 py-1 text-sm" value={start.date} onChange={(e) => setStart({ date: e.target.value, time: '' })} aria-label="Start date" />
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              End (optional)
              <input type="date" className="rounded border px-2 py-1 text-sm" value={end.date} onChange={(e) => setEnd({ date: e.target.value, time: '' })} aria-label="End date (inclusive, optional)" />
            </span>
          </>
        ) : (
          <>
            <DateTimeInput label="Start" value={start} onChange={setStart} />
            <DateTimeInput label="End (optional)" value={end} onChange={setEnd} />
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className="flex-1 min-w-[160px] rounded border px-2 py-1 text-sm"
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
          title="Repeat this entry"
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
        aria-label="Entry notes"
      />
      {attachments}
      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void save()} disabled={busy || !title.trim()}>Save</Button>
        <Button type="button" variant="ghost" onClick={() => void onMoveToTask()} disabled={busy} title="Create a linked task and keep this event/evidence intact">Create linked task</Button>
        <Button type="button" variant="danger" onClick={() => void onDelete()} disabled={busy}>Delete</Button>
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
        <Link href="/tasks" className="ml-auto text-xs underline">Open Tasks</Link>
      </div>
    </div>
  );
}
