'use client';

import Link from 'next/link';
import { useUpcomingTasks } from '../hooks/useUpcomingTasks';
import { QuickAddTask } from './QuickAddTask';
import { UpcomingTaskList } from './UpcomingTaskList';

/** Compact "what's due today" panel for the Timeline side bar. */
export function TodayTasksPanel() {
  const { overdue, missingDue, upcoming, loading, reload, complete } = useUpcomingTasks(1);
  return (
    <div className="space-y-2">
      <QuickAddTask compact onAdded={() => void reload()} />
      {!loading && missingDue.length > 0 && (
        <p className="text-xs text-amber-800">
          <Link href="/tasks#scheduling" className="underline">{missingDue.length} task(s) without a due date</Link>
        </p>
      )}
      {loading ? (
        <p className="text-xs text-gray-500">Loading…</p>
      ) : (
        <UpcomingTaskList
          overdue={overdue}
          upcoming={upcoming}
          onComplete={(t) => void complete(t)}
          emptyText="Nothing due today."
        />
      )}
      <Link href="/tasks" className="text-xs underline">All tasks</Link>
    </div>
  );
}
