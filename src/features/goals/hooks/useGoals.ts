/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, toDateInputValue, today, toLocalDateString } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import {
  goalDateToTaskDue,
  goalStatusToTaskPatch,
  taskNotesFromGoal,
} from '@/lib/utils/lifecycle';
import type { Goal, GoalStatus, GoalTaskLink } from '../types';
import { moveGoalToIndex, sortGoals } from '../order';
import type { Task } from '@/features/tasks/types';
import { insertTask } from '@/features/tasks/api';
import { track } from '@/lib/telemetry/client';

function isPastDate(dateStr: string): boolean {
  return dateStr < today();
}

export function derivedStatus(goal: Goal): GoalStatus {
  if (goal.status === 'pending' && isPastDate(goal.date)) return 'carried';
  return goal.status as GoalStatus;
}

export function useGoals(range: DateRange = 'today') {
  const supabase = createClient();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [links, setLinks] = useState<GoalTaskLink[]>([]);
  const [loading, setLoading] = useState(true);
  const submittingRef = useRef(false);
  const [title, setTitle] = useState('');
  const [criterion, setCriterion] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [yesterdayPending, setYesterdayPending] = useState<Goal[]>([]);
  const [selectedCarry, setSelectedCarry] = useState<Set<string>>(new Set());
  const [reordering, setReordering] = useState(false);
  const reorderInFlight = useRef(false);

  const load = useCallback(async () => {
    const bounds = getDateBounds(range);
    let query = supabase
      .from('goals')
      .select('*')
      .order('date', { ascending: true })
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    if (bounds.from) query = query.gte('date', toDateInputValue(bounds.from));
    if (bounds.to) query = query.lte('date', toDateInputValue(bounds.to));
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = toLocalDateString(yesterday);
    const [{ data }, { data: yData }, { data: taskRows }, { data: linkRows }] = await Promise.all([
      query,
      supabase.from('goals').select('*').eq('date', yStr).eq('status', 'pending'),
      supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('goal_tasks').select('*').limit(5000),
    ]);
    setGoals(sortGoals((data ?? []) as Goal[]));
    setYesterdayPending((yData ?? []) as Goal[]);
    setTasks((taskRows ?? []) as Task[]);
    setLinks((linkRows ?? []) as GoalTaskLink[]);
    setSelectedCarry(new Set());
    setError(null);
    setLoading(false);
  }, [supabase, range, setError]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Ask the server for `max(position) + 1` on a date (safe across ranges/deletes). */
  async function nextPositionForDate(date: string): Promise<number> {
    const { data } = await supabase
      .from('goals')
      .select('position')
      .eq('date', date)
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? Number(data.position) + 1 : 0;
  }

  async function addGoal(e: React.FormEvent): Promise<Goal | null> {
    e.preventDefault();
    if (submittingRef.current || !title.trim()) return null;
    submittingRef.current = true;
    const savedTitle = title;
    const savedCriterion = criterion;
    const savedNotes = notes;
    setTitle('');
    setCriterion('');
    setNotes('');
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes); return null; }
      const position = await nextPositionForDate(today());
      const { data, error } = await supabase
        .from('goals')
        .insert({
          user_id: userData.user.id,
          date: today(),
          title: savedTitle.trim(),
          criterion: savedCriterion.trim() || null,
          notes: savedNotes.trim() || null,
          status: 'pending',
          position,
        })
        .select()
        .single();
      if (error) { setError(error.message); setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes); return null; }
      if (data) {
        setGoals((g) => sortGoals([...g, data as Goal]));
        setError(null);
        track('goal.create');
        return data as Goal;
      }
      setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes);
      return null;
    } catch {
      setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes);
      return null;
    } finally {
      submittingRef.current = false;
    }
  }

  async function setStatus(goal: Goal, status: GoalStatus) {
    const { data, error } = await supabase
      .from('goals')
      .update({ status })
      .eq('id', goal.id)
      .select()
      .single();
    if (error) {
      console.error('Failed to update goal status:', error.message);
      setError(error.message);
      return;
    }
    if (data) {
      setGoals((g) => g.map((x) => (x.id === goal.id ? (data as Goal) : x)));
      track('goal.status');
      if (status === 'done') {
        // The DB trigger completed linked tasks + stamped linked metrics; refresh tasks.
        const { data: taskRows } = await supabase
          .from('tasks')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000);
        if (taskRows) setTasks(taskRows as Task[]);
      }
    }
  }

  async function linkGoalToTask(goalId: string, taskId: string): Promise<boolean> {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return false;
    const { error } = await supabase
      .from('goal_tasks')
      .upsert(
        { user_id: userData.user.id, goal_id: goalId, task_id: taskId },
        { onConflict: 'goal_id,task_id', ignoreDuplicates: true },
      );
    if (error) {
      console.error('linkGoalToTask:', error.message);
      setError(error.message);
      return false;
    }
    setLinks((prev) =>
      prev.some((l) => l.goal_id === goalId && l.task_id === taskId)
        ? prev
        : [...prev, { user_id: userData.user.id, goal_id: goalId, task_id: taskId, created_at: new Date().toISOString() }],
    );
    track('goal.link');
    return true;
  }

  async function unlinkGoalFromTask(goalId: string, taskId: string): Promise<boolean> {
    const { error } = await supabase.from('goal_tasks').delete().eq('goal_id', goalId).eq('task_id', taskId);
    if (error) {
      console.error('unlinkGoalFromTask:', error.message);
      setError(error.message);
      return false;
    }
    setLinks((prev) => prev.filter((l) => !(l.goal_id === goalId && l.task_id === taskId)));
    track('goal.unlink');
    return true;
  }

  /**
   * Convert a goal into a linked task (explicit status mapping, notes +
   * criterion → description, goal date → date-only due at end of day).
   * Attachments are copied by the view via `useAttachments.copyForEntity`.
   */
  async function convertGoalToTask(goal: Goal) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const due = goalDateToTaskDue(goal.date);
    const taskPatch = goalStatusToTaskPatch(goal.status);
    const { data, error } = await insertTask(supabase, userData.user.id, {
      title: goal.title,
      notes: taskNotesFromGoal(goal.notes, goal.criterion),
      due_at: due?.due_at ?? null,
      due_all_day: due?.due_all_day ?? false,
      status: taskPatch.status,
      percent_complete: taskPatch.percent_complete,
      completed_at: taskPatch.completed_at,
    });
    if (error || !data) {
      if (error) {
        console.error('convertGoalToTask:', error.message);
        setError(error.message);
      }
      return null;
    }
    const task = data as Task;
    setTasks((prev) => [task, ...prev.filter((t) => t.id !== task.id)]);
    const { error: linkError } = await supabase
      .from('goal_tasks')
      .insert({ user_id: userData.user.id, goal_id: goal.id, task_id: task.id });
    if (linkError) {
      console.error('convertGoalToTask link:', linkError.message);
      setError(linkError.message);
    } else {
      setLinks((prev) => [
        ...prev.filter((l) => !(l.goal_id === goal.id && l.task_id === task.id)),
        { user_id: userData.user.id, goal_id: goal.id, task_id: task.id, created_at: new Date().toISOString() },
      ]);
    }
    track('goal.convert_to_task');
    return task;
  }

  async function updateGoal(id: string, patch: Partial<Goal>) {
    const { data, error } = await supabase.from('goals').update(patch).eq('id', id).select().single();
    if (error) {
      console.error('Failed to update goal:', error.message);
      setError(error.message);
      return;
    }
    if (data) setGoals((g) => g.map((x) => (x.id === id ? (data as Goal) : x)));
  }

  async function carryOver(goal: Goal) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const todayStr = today();
    const position = await nextPositionForDate(todayStr);
    // mark original as carried
    await supabase.from('goals').update({ status: 'carried' }).eq('id', goal.id);
    // create today's copy
    const { data } = await supabase
      .from('goals')
      .insert({
        user_id: userData.user.id,
        date: todayStr,
        title: goal.title,
        criterion: goal.criterion,
        notes: goal.notes,
        status: 'pending',
        carried_from: goal.id,
        position,
      })
      .select()
      .single();
    if (data) {
      const carried = data as Goal;
      const previousLinks = links.filter((l) => l.goal_id === goal.id);
      if (previousLinks.length > 0) {
        const copied = previousLinks.map((l) => ({
          user_id: userData.user.id,
          goal_id: carried.id,
          task_id: l.task_id,
        }));
        const { data: copiedRows, error: linkError } = await supabase.from('goal_tasks').insert(copied).select();
        if (linkError) {
          console.error('carryOver links:', linkError.message);
        } else if (copiedRows) {
          setLinks((prev) => [...prev, ...(copiedRows as GoalTaskLink[])]);
        }
      }
      track('goal.carryover');
      setGoals((g) =>
        sortGoals(g.map((x) => (x.id === goal.id ? { ...x, status: 'carried' } : x)).concat(carried)),
      );
      setYesterdayPending((prev) => prev.filter((g) => g.id !== goal.id));
      setSelectedCarry((prev) => {
        const next = new Set(prev);
        next.delete(goal.id);
        return next;
      });
    }
  }

  async function carryOverYesterday() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = toLocalDateString(yesterday);
    const { data } = await supabase
      .from('goals')
      .select('*')
      .eq('date', yStr)
      .eq('status', 'pending');
    for (const g of (data ?? []) as Goal[]) {
      await carryOver(g);
    }
  }

  async function carryOverSelected(selected: Goal[]) {
    for (const g of selected) {
      await carryOver(g);
    }
  }

  async function discardGoal(goal: Goal) {
    const { data, error } = await supabase
      .from('goals')
      .update({ status: 'carried' })
      .eq('id', goal.id)
      .select()
      .single();
    if (error) {
      setError(error.message);
      return;
    }
    if (data) {
      setYesterdayPending((prev) => prev.filter((g) => g.id !== goal.id));
      setSelectedCarry((prev) => {
        const next = new Set(prev);
        next.delete(goal.id);
        return next;
      });
    }
  }

  /** Optimistically move a goal within its own date; roll back if the RPC fails. */
  async function reorderGoal(id: string, targetIndex: number): Promise<boolean> {
    if (reorderInFlight.current) return false;
    const previous = goals;
    const outcome = moveGoalToIndex(previous, id, targetIndex);
    if (!outcome.changed || !outcome.date) return false;

    reorderInFlight.current = true;
    setReordering(true);
    setGoals(outcome.goals);

    const { error } = await supabase.rpc('reorder_goals', {
      p_date: outcome.date,
      p_ids: outcome.orderedIds,
    });

    if (error) {
      setGoals(previous);
      setError(`Could not save goal order: ${error.message}`);
      reorderInFlight.current = false;
      setReordering(false);
      return false;
    }

    setError(null);
    track('goal.reorder');
    reorderInFlight.current = false;
    setReordering(false);
    return true;
  }

  async function remove(id: string) {
    await supabase.from('goals').delete().eq('id', id);
    setGoals((g) => g.filter((x) => x.id !== id));
  }

  const pendingYesterday = goals.filter((g) => g.date < today() && g.status === 'pending').length;

  return {
    goals,
    tasks,
    links,
    loading,
    error,
    title,
    setTitle,
    criterion,
    setCriterion,
    notes,
    setNotes,
    addGoal,
    reorderGoal,
    reordering,
    setStatus,
    updateGoal,
    linkGoalToTask,
    unlinkGoalFromTask,
    convertGoalToTask,
    carryOver,
    discardGoal,
    carryOverSelected,
    carryOverYesterday,
    yesterdayPending,
    selectedCarry,
    setSelectedCarry,
    remove,
    derivedStatus,
    pendingYesterday,
  };
}
