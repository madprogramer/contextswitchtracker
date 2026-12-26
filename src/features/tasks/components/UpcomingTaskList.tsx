'use client';

import type { ReactNode } from 'react';
import { TrafficLight } from '@/components/ui/TrafficLight';
import type { ScheduleTask } from '@/lib/utils/schedule';
import { formatTaskWhen } from '../scheduleFields';

function when(t: ScheduleTask) {
  if (t.dtstart) return formatTaskWhen(t.dtstart, t.dtstartAllDay, 'start');
  if (t.due) return formatTaskWhen(t.due, t.dueAllDay, 'due');
  return '';
}

/** Overdue + upcoming open tasks with an inline "done" checkbox and optional time-tracking controls. */
export function UpcomingTaskList({ overdue, upcoming, onComplete, emptyText, renderTaskTime }: {
  overdue: ScheduleTask[];
  upcoming: ScheduleTask[];
  onComplete: (t: ScheduleTask) => void;
  emptyText?: ReactNode;
  renderTaskTime?: (taskId: string, taskTitle: string) => ReactNode;
}) {
  const row = (t: ScheduleTask, late: boolean) => (
    <li key={t.id} className="text-sm">
      <div className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" onChange={() => onComplete(t)} aria-label={`Mark “${t.title}” done`} />
        <span className="flex-1 min-w-0 break-words">
          {late ? (
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">overdue · {when(t)}</span>
          ) : (
            <span className="text-xs text-gray-500">{when(t)}</span>
          )}{' '}
          {t.title}
          {t.priority && t.priority > 0 ? <span className="ml-1 text-xs text-gray-500">P{t.priority}</span> : null}
        </span>
        <TrafficLight value={t.privacy ?? 'full'} label={t.title} />
      </div>
      {renderTaskTime && <div className="mt-1 ml-6">{renderTaskTime(t.id, t.title)}</div>}
    </li>
  );

  return (
    <ul className="space-y-1">
      {overdue.map((t) => row(t, true))}
      {upcoming.map((t) => row(t, false))}
      {overdue.length === 0 && upcoming.length === 0 && <li className="text-sm text-gray-500">{emptyText ?? 'Nothing due.'}</li>}
    </ul>
  );
}
