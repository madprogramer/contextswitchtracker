/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { CLIENT_TASK_COLUMNS, taskFromRow, type ScheduleTask } from '@/lib/utils/schedule';
import { useSchedule } from '@/features/calendar/hooks/useSchedule';
import { scheduleBounds } from '@/features/calendar/rangePresets';
import { setTaskCompleted } from '../api';

const SOURCES = { tasks: true, events: false, interruptions: false, unscheduledTasks: false };

/**
 * Open tasks that need attention: overdue (due before now) and those starting
 * or due within today + the next `days - 1` days.
 */
export function useUpcomingTasks(days: 1 | 7 = 7) {
  const supabase = createClient();
  const { from, to } = useMemo(() => scheduleBounds(days === 1 ? 'today' : 'next7'), [days]);
  const { openTasks, loading, reload: reloadWindow } = useSchedule(from, to, SOURCES);
  const [overdue, setOverdue] = useState<ScheduleTask[]>([]);
  const [missingDue, setMissingDue] = useState<ScheduleTask[]>([]);
  const [now, setNow] = useState(0);

  const loadOverdue = useCallback(async () => {
    const at = Date.now();
    const { data } = await supabase
      .from('tasks')
      .select(CLIENT_TASK_COLUMNS)
      .is('archived_at', null)
      .lt('due_at', new Date(at).toISOString())
      .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
      .order('due_at', { ascending: true })
      .limit(50);
    setOverdue((data ?? []).map((r) => taskFromRow(r as Record<string, unknown>)));
    setNow(at);
  }, [supabase]);

  const loadMissingDue = useCallback(async () => {
    const { data } = await supabase
      .from('tasks')
      .select(CLIENT_TASK_COLUMNS)
      .is('archived_at', null)
      .is('due_at', null)
      .in('status', ['NEEDS-ACTION', 'IN-PROCESS'])
      .order('created_at', { ascending: false })
      .limit(50);
    setMissingDue((data ?? []).map((r) => taskFromRow(r as Record<string, unknown>)));
  }, [supabase]);

  useEffect(() => { void loadOverdue(); }, [loadOverdue]);
  useEffect(() => { void loadMissingDue(); }, [loadMissingDue]);

  const overdueIds = useMemo(() => new Set(overdue.map((t) => t.id)), [overdue]);
  const upcoming = useMemo(() => openTasks.filter((t) => !overdueIds.has(t.id)), [openTasks, overdueIds]);

  const reload = useCallback(async () => {
    await Promise.all([reloadWindow(), loadOverdue(), loadMissingDue()]);
  }, [reloadWindow, loadOverdue, loadMissingDue]);

  async function complete(task: ScheduleTask) {
    // Optimistic: drop it from both lists, then refresh.
    setOverdue((prev) => prev.filter((t) => t.id !== task.id));
    const { error } = await setTaskCompleted(supabase, { id: task.id, sequence: task.sequence ?? 0 }, true);
    if (error) console.error('complete task:', error.message);
    await reload();
  }

  return { overdue, missingDue, upcoming, loading, reload, complete, now, from, to };
}
