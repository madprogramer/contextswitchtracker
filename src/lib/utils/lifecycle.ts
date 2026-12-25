import { toLocalDateString } from './date';

/**
 * Shared task/goal lifecycle helpers (#29).
 *
 * Tasks and goals stay separate models:
 * - tasks are CalDAV/VTODO `tasks` (promises / responsibilities),
 * - goals are falsifiable daily `goals` (hypotheses for today's agenda).
 *
 * This module maps their vocabularies and computes goal-style UI lifecycle
 * states for tasks without changing the stored RFC 5545 status values.
 */

export type LifecycleStatus = 'pending' | 'in-process' | 'done' | 'failed' | 'carried';

export const LIFECYCLE_LABELS: Record<LifecycleStatus, string> = {
  pending: 'pending',
  'in-process': 'in process',
  done: 'done',
  failed: 'failed',
  carried: 'carried',
};

export const LIFECYCLE_COLORS: Record<LifecycleStatus, string> = {
  pending: 'text-gray-500',
  'in-process': 'text-blue-600',
  done: 'text-green-600',
  failed: 'text-red-600',
  carried: 'text-orange-600',
};

export type GoalStatusLike = 'pending' | 'done' | 'failed' | 'carried' | string;
export type TaskStatusLike = 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED' | string;

type TaskLifecycleInput = {
  status: TaskStatusLike;
  due_at?: string | null;
};

/** Goals already store the canonical daily lifecycle. */
export function goalLifecycleStatus(status: GoalStatusLike): LifecycleStatus {
  if (status === 'done') return 'done';
  if (status === 'failed') return 'failed';
  if (status === 'carried') return 'carried';
  return 'pending';
}

/**
 * A task is "carried" for display when it is still open but its due date falls
 * before today's local date. Since tasks are atomic promises (not copied like
 * daily goals), carrying it over moves the same task's due date to today.
 */
export function isTaskCarried(task: TaskLifecycleInput, now: Date = new Date()): boolean {
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED') return false;
  if (!task.due_at) return false;
  const due = new Date(task.due_at);
  if (Number.isNaN(due.getTime())) return false;
  return toLocalDateString(due) < toLocalDateString(now);
}

/** Derived display status for a task: goal-style badge alongside CalDAV fields. */
export function taskLifecycleStatus(task: TaskLifecycleInput, now: Date = new Date()): LifecycleStatus {
  if (task.status === 'COMPLETED') return 'done';
  if (task.status === 'CANCELLED') return 'failed';
  if (isTaskCarried(task, now)) return 'carried';
  if (task.status === 'IN-PROCESS') return 'in-process';
  return 'pending';
}

/** Move a task's due date to today in the same local time (all-day stays 23:59). */
export function nextTaskDueToday(dueAt: string, now: Date = new Date()): string {
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return dueAt;
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    due.getHours(),
    due.getMinutes(),
    due.getSeconds(),
    due.getMilliseconds(),
  );
  return target.toISOString();
}

/** Explicit transformation of task status → goal status when converting. */
export function taskStatusToGoalStatus(status: TaskStatusLike): 'pending' | 'done' | 'failed' {
  if (status === 'COMPLETED') return 'done';
  if (status === 'CANCELLED') return 'failed';
  return 'pending';
}

/** Explicit transformation of goal status → VTODO fields when converting. */
export function goalStatusToTaskPatch(
  status: GoalStatusLike,
  now: Date = new Date(),
): {
  status: 'NEEDS-ACTION' | 'COMPLETED' | 'CANCELLED';
  percent_complete: number;
  completed_at: string | null;
} {
  if (status === 'done') {
    return { status: 'COMPLETED', percent_complete: 100, completed_at: now.toISOString() };
  }
  if (status === 'failed') {
    return { status: 'CANCELLED', percent_complete: 0, completed_at: null };
  }
  return { status: 'NEEDS-ACTION', percent_complete: 0, completed_at: null };
}

/** Goal notes/criterion → task DESCRIPTION text (criteria kept as "Done when: …"). */
export function taskNotesFromGoal(notes: string | null | undefined, criterion: string | null | undefined): string | null {
  const parts: string[] = [];
  const n = notes?.trim();
  const c = criterion?.trim();
  if (n) parts.push(n);
  if (c) parts.push(`Done when: ${c}`);
  return parts.length > 0 ? parts.join('\n\n') : null;
}

/** Goal date → date-only task due at 23:59 local (VTODO VALUE=DATE convention). */
export function goalDateToTaskDue(date: string): { due_at: string; due_all_day: true } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  return { due_at: d.toISOString(), due_all_day: true };
}

/** CalDAV status patch for explicit task lifecycle actions (failed/reset/complete). */
export function taskStatusPatch(
  task: { sequence?: number | null },
  status: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED',
  now: Date = new Date(),
): {
  status: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';
  done: boolean;
  percent_complete: number;
  completed_at: string | null;
  sequence: number;
} {
  const completing = status === 'COMPLETED';
  return {
    status,
    done: completing,
    percent_complete: completing ? 100 : 0,
    completed_at: completing ? now.toISOString() : null,
    sequence: (task.sequence ?? 0) + 1,
  };
}
