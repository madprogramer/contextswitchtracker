'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useUpcomingTasks } from '../hooks/useUpcomingTasks';
import { QuickAddTask } from './QuickAddTask';
import { UpcomingTaskList } from './UpcomingTaskList';
import { useExecutions } from '@/features/executions/hooks/useExecutions';
import { TaskExecutionPanel } from '@/features/executions/components/TaskExecutionPanel';
import { groupExecutionsByTask } from '@/features/executions/group';

/** Compact "what's due today" panel for the Timeline side bar. */
export function TodayTasksPanel() {
  const { overdue, missingDue, upcoming, loading, reload, complete } = useUpcomingTasks(1);
  const executionsApi = useExecutions();
  const executionsByTask = useMemo(() => groupExecutionsByTask(executionsApi.executions), [executionsApi.executions]);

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
          renderTaskTime={renderTaskTime}
          emptyText="Nothing due today."
        />
      )}
      <Link href="/tasks" className="text-xs underline">All tasks</Link>
    </div>
  );
}
