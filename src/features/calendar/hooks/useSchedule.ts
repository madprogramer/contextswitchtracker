/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  EVENT_COLUMNS,
  INTERRUPTION_COLUMNS,
  deriveEventEnds,
  expandRecurringEvents,
  CLIENT_TASK_COLUMNS as TASK_COLUMNS,
  eventFromRow,
  isOpenTask,
  sortSchedule,
  taskFromRow,
  type ScheduleItem,
  type ScheduleTask,
} from '@/lib/utils/schedule';
import { dependencyFromRow, taskIcsRelations } from '@/lib/utils/taskDependencies';

export type ScheduleSources = {
  tasks: boolean;
  events: boolean;
  interruptions: boolean;
  /** Open tasks that have neither a start nor a due date. */
  unscheduledTasks: boolean;
};

export const DEFAULT_SOURCES: ScheduleSources = {
  tasks: true,
  events: true,
  interruptions: false,
  unscheduledTasks: false,
};

type Row = Record<string, unknown>;

/**
 * Loads the schedule (tasks placed by start/due, events, interruptions) for
 * [from, to]. Used by the Calendar page export and the Dashboard card.
 */
export function useSchedule(from: Date, to: Date, sources: ScheduleSources) {
  const supabase = createClient();
  const [items, setItems] = useState<ScheduleItem[]>([]);
  /** Archived task partners referenced by `events.source_task_id` (for Calendar coalescing/milestones). */
  const [linkedTasks, setLinkedTasks] = useState<ScheduleTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  const { tasks, events, interruptions, unscheduledTasks } = sources;

  const load = useCallback(async () => {
    setLoading(true);
    const errors: string[] = [];
    const collect = <T,>(res: { data: T[] | null; error: { message: string } | null }) => {
      if (res.error) errors.push(res.error.message);
      return res.data ?? [];
    };

    const eventsOverlapping = events
      ? supabase
          .from('events')
          .select(EVENT_COLUMNS)
          .lte('occurred_at', toIso)
          .or(`ends_at.gte.${fromIso},occurred_at.gte.${fromIso}`)
          .order('occurred_at', { ascending: true })
          .limit(2000)
      : null;
    // Recurring masters may start before the range; expand their occurrences below.
    const eventsRecurring = events
      ? supabase
          .from('events')
          .select(EVENT_COLUMNS)
          .not('recurrence', 'is', null)
          .lte('occurred_at', toIso)
          .order('occurred_at', { ascending: true })
          .limit(2000)
      : null;

    const interruptionsQuery = interruptions
      ? supabase
          .from('interruptions')
          .select(INTERRUPTION_COLUMNS)
          .gte('occurred_at', fromIso)
          .lte('occurred_at', toIso)
          .order('occurred_at', { ascending: true })
          .limit(2000)
      : null;

    const tasksBy = (column: 'due_at' | 'dtstart_at') =>
      supabase
        .from('tasks')
        .select(TASK_COLUMNS)
        .is('archived_at', null)
        .gte(column, fromIso)
        .lte(column, toIso)
        .limit(2000);

    const dependencyQuery = tasks
      ? supabase.from('task_dependencies').select('*').limit(5000)
      : null;

    const [ev, evRecurring, intr, byDue, byStart, undated, deps] = await Promise.all([
      eventsOverlapping,
      eventsRecurring,
      interruptionsQuery,
      tasks ? tasksBy('due_at') : null,
      tasks ? tasksBy('dtstart_at') : null,
      unscheduledTasks
        ? supabase
            .from('tasks')
            .select(TASK_COLUMNS)
            .is('archived_at', null)
            .is('due_at', null)
            .is('dtstart_at', null)
            .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
            .order('created_at', { ascending: false })
            .limit(500)
        : null,
      dependencyQuery,
    ]);

    const next: ScheduleItem[] = [];
    if (ev || evRecurring) {
      const eventRows = new Map<string, Record<string, unknown>>();
      if (ev) for (const row of collect(ev)) eventRows.set(String((row as Row).id), row as Row);
      if (evRecurring) for (const row of collect(evRecurring)) eventRows.set(String((row as Row).id), row as Record<string, unknown>);
      next.push(...Array.from(eventRows.values()).map((r) => eventFromRow(r, 'event')));
    }
    if (intr) next.push(...collect(intr).map((r) => eventFromRow(r as unknown as Row, 'interruption')));

    // Events converted from tasks keep the task archived; load those linked tasks so
    // Calendar can show lifecycle milestones inline and coalesce the pair.
    const linkedTaskIds = new Set<string>();
    for (const item of next) {
      if (item.kind === 'event' && item.sourceTaskId) linkedTaskIds.add(item.sourceTaskId);
    }
    let linked: ScheduleTask[] = [];
    if (linkedTaskIds.size > 0) {
      const { data, error: linkError } = await supabase
        .from('tasks')
        .select(TASK_COLUMNS)
        .in('id', Array.from(linkedTaskIds))
        .limit(2000);
      if (linkError) errors.push(linkError.message);
      linked = (data ?? []).map((row) => taskFromRow(row as Row));
    }

    const taskMap = new Map<string, ScheduleTask>();
    for (const res of [byDue, byStart, undated]) {
      if (!res) continue;
      for (const row of collect(res)) {
        const t = taskFromRow(row as Row);
        // A task with a start date outside the range is placed by its start; skip it if only its due matched.
        if (res !== undated && t.dtstart && (t.dtstart < fromIso || t.dtstart > toIso)) continue;
        taskMap.set(t.id, t);
      }
    }
    if (deps) {
      const edges = collect(deps).map((row) => dependencyFromRow(row as Row));
      const uidByTaskId = new Map(Array.from(taskMap.values()).map((t) => [t.id, t.uid]));
      for (const task of taskMap.values()) {
        const related = taskIcsRelations(task.id, edges, uidByTaskId);
        if (related.length > 0) task.related = related;
      }
    }
    next.push(...taskMap.values());

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const expanded = expandRecurringEvents(next, fromIso, toIso, tz);
    setItems(sortSchedule(deriveEventEnds(expanded, tz)));
    setLinkedTasks(linked.filter((t) => !taskMap.has(t.id)));
    setError(errors.length > 0 ? errors.join('; ') : null);
    setLoading(false);
  }, [supabase, fromIso, toIso, tasks, events, interruptions, unscheduledTasks]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTasks = items.filter((i): i is ScheduleTask => i.kind === 'task' && isOpenTask(i));

  return { items, linkedTasks, openTasks, loading, error, reload: load };
}
