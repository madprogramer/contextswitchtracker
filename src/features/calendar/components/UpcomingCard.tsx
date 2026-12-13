'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { toLocalDateString } from '@/lib/utils/date';
import { DayLight } from './DayLights';
import { createClient } from '@/lib/supabase/client';
import { TASK_COLUMNS_WITH_PRIVACY as TASK_COLUMNS, scheduleToText, taskFromRow, type ScheduleTask } from '@/lib/utils/schedule';
import { useSchedule } from '../hooks/useSchedule';
import { rangeLabel, scheduleBounds } from '../rangePresets';

const SOURCES = { tasks: true, events: false, interruptions: false, unscheduledTasks: false };

function when(t: ScheduleTask) {
  const at = t.dtstart ?? t.due;
  if (!at) return '';
  const d = new Date(at);
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const endOfDay = d.getHours() === 23 && d.getMinutes() === 59;
  return endOfDay ? date : `${date} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

/** Dashboard card: overdue + next 7 days of open tasks, with one-click share. */
export function UpcomingCard() {
  const { from, to } = useMemo(() => scheduleBounds('next7'), []);
  const { openTasks, loading } = useSchedule(from, to, SOURCES);
  const [overdue, setOverdue] = useState<ScheduleTask[]>([]);
  const [copied, setCopied] = useState(false);

  const fromIso = from.toISOString();
  useEffect(() => {
    const supabase = createClient();
    void supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .lt('due_at', fromIso)
      .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
      .order('due_at', { ascending: true })
      .limit(50)
      .then(({ data }) => setOverdue((data ?? []).map((r) => taskFromRow(r as Record<string, unknown>))));
  }, [fromIso]);

  async function copyWeek() {
    const text = scheduleToText(openTasks, { format: 'text', title: `Schedule ${rangeLabel(from, to)}` });
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className="rounded border p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-medium">Upcoming tasks (next 7 days)</h2>
        <div className="flex flex-wrap items-center gap-2">
          <DayLight day={toLocalDateString(from)} label="Today shared as" />
          <Button type="button" variant="ghost" onClick={() => void copyWeek()} disabled={loading}>{copied ? 'Copied' : 'Copy as text'}</Button>
          <Link href="/calendar" className="rounded bg-black px-3 py-2 text-sm font-medium text-white">Share schedule</Link>
        </div>
      </div>
      {overdue.length > 0 && (
        <ul className="space-y-1">
          {overdue.map((t) => (
            <li key={t.id} className="text-sm">
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">overdue · {when(t)}</span> {t.title}
            </li>
          ))}
        </ul>
      )}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <ul className="space-y-1">
          {openTasks.map((t) => (
            <li key={t.id} className="text-sm">
              <TrafficLight value={t.privacy ?? 'full'} label={t.title} />{' '}
              <span className="text-xs text-gray-500">{when(t)}</span> — {t.title}
              {t.priority && t.priority > 0 ? <span className="ml-1 text-xs text-gray-500">P{t.priority}</span> : null}
            </li>
          ))}
          {openTasks.length === 0 && <li className="text-sm text-gray-500">Nothing due in the next 7 days. <Link className="underline" href="/tasks">Add a task</Link></li>}
        </ul>
      )}
    </section>
  );
}
