'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { toLocalDateString } from '@/lib/utils/date';
import { scheduleToText } from '@/lib/utils/schedule';
import { QuickAddTask } from '@/features/tasks/components/QuickAddTask';
import { UpcomingTaskList } from '@/features/tasks/components/UpcomingTaskList';
import { useUpcomingTasks } from '@/features/tasks/hooks/useUpcomingTasks';
import { useExecutions } from '@/features/executions/hooks/useExecutions';
import { TaskExecutionPanel } from '@/features/executions/components/TaskExecutionPanel';
import { groupExecutionsByTask } from '@/features/executions/group';
import { rangeLabel } from '../rangePresets';
import { DayLight } from './DayLights';
import { TodayExport } from './TodayExport';

/** Dashboard card: quick-add, overdue + next 7 days of open tasks (tick to complete), one-click share. */
export function UpcomingCard() {
  const { overdue, missingDue, upcoming, loading, reload, complete, from, to } = useUpcomingTasks(7);
  const executionsApi = useExecutions();
  const executionsByTask = useMemo(() => groupExecutionsByTask(executionsApi.executions), [executionsApi.executions]);
  const [copied, setCopied] = useState(false);

  function renderTaskTime(taskId: string, taskTitle: string) {
    return (
      <TaskExecutionPanel
        taskId={taskId}
        taskTitle={taskTitle}
        executions={executionsByTask.get(taskId) ?? []}
        onAdd={executionsApi.addExecution}
        onFinish={executionsApi.finishExecution}
        onUpdate={executionsApi.updateExecution}
        onRemove={executionsApi.removeExecution}
      />
    );
  }

  async function copyWeek() {
    const text = scheduleToText([...overdue, ...upcoming], { format: 'text', title: `Schedule ${rangeLabel(from, to)}` });
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section className="rounded border p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-medium">
          Tasks: overdue &amp; next 7 days
          {overdue.length > 0 && <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 text-xs text-white">{overdue.length} overdue</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <DayLight day={toLocalDateString(from)} label="Today shared as" />
          <TodayExport />
          <Button type="button" variant="ghost" onClick={() => void copyWeek()} disabled={loading}>{copied ? 'Copied' : 'Copy as text'}</Button>
          <Link href="/calendar/share#share" className="rounded bg-black px-3 py-2 text-sm font-medium text-white">Share schedule</Link>
        </div>
      </div>
      <QuickAddTask onAdded={() => void reload()} />
      {!loading && (overdue.length > 0 || missingDue.length > 0) && (
        <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">
          {overdue.length > 0 && `${overdue.length} overdue`}
          {overdue.length > 0 && missingDue.length > 0 ? ' · ' : ''}
          {missingDue.length > 0 && `${missingDue.length} without a due date`}
          {' '}· <Link href="/tasks#scheduling" className="underline">Review &amp; schedule →</Link>
        </p>
      )}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <UpcomingTaskList
          overdue={overdue}
          upcoming={upcoming}
          onComplete={(t) => void complete(t)}
          renderTaskTime={renderTaskTime}
          emptyText={<>Nothing due in the next 7 days. <Link className="underline" href="/tasks">All tasks</Link></>}
        />
      )}
    </section>
  );
}
