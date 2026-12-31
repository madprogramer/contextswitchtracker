import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { today } from '@/lib/utils/date';
import { nextTaskDueToday, taskStatusPatch, taskStatusToGoalStatus } from '@/lib/utils/lifecycle';
import type { ParsedVTodo } from '@/lib/utils/vtodo';
import {
  createsDependencyCycle,
  dependencyEdgesFromParsed,
  dependencyFromRow,
  type TaskDependency,
  type TaskDependencyKind,
} from '@/lib/utils/taskDependencies';
import type { Goal, GoalTaskLink } from '@/features/goals/types';
import {
  canonicalGoalIdForLineage,
  indexGoalLineages,
  lineageVersionsForGoalId,
} from '@/features/goals/lineage';
import type { Task, TaskList } from '../types';
import { insertTask, isMissingColumnError, setTaskArchived as apiSetTaskArchived, withoutOptional, type TaskDraft } from '../api';
import type { DurableOutcome } from '../taskOutcomes';
import { track } from '@/lib/telemetry/client';

export type { TaskDraft };

export { newTaskUid } from '../api';

export function newListUid() {
  return `cst-list-${crypto.randomUUID()}@contextswitchtracker`;
}

/** Fields that calendar clients care about: changing them bumps VTODO SEQUENCE. */
const SEQUENCE_FIELDS: (keyof Task)[] = [
  'title', 'notes', 'due_at', 'dtstart_at', 'due_all_day', 'dtstart_all_day', 'priority', 'status', 'percent_complete',
];


export function useTasks() {
  const supabase = createClient();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [links, setLinks] = useState<GoalTaskLink[]>([]);
  const [outcomes, setOutcomes] = useState<DurableOutcome[]>([]);
  const [dependencies, setDependencies] = useState<TaskDependency[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOutcomes = useCallback(async () => {
    const { data } = await supabase
      .from('task_outcomes')
      .select('id,task_id,outcome,closed_at,note')
      .order('closed_at', { ascending: false })
      .limit(5000);
    setOutcomes((data ?? []) as DurableOutcome[]);
  }, [supabase]);

  const load = useCallback(async () => {
    const [{ data: rows }, { data: listRows }, { data: goalRows }, { data: linkRows }, { data: dependencyRows }] = await Promise.all([
      supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('task_lists').select('*').order('name', { ascending: true }),
      supabase.from('goals').select('*').order('date', { ascending: false }).order('position', { ascending: true }).limit(5000),
      supabase.from('goal_tasks').select('*').limit(5000),
      supabase.from('task_dependencies').select('*').order('created_at', { ascending: true }).limit(5000),
    ]);
    setTasks((rows ?? []) as Task[]);
    setLists((listRows ?? []) as TaskList[]);
    setGoals((goalRows ?? []) as Goal[]);
    setLinks((linkRows ?? []) as GoalTaskLink[]);
    setDependencies(((dependencyRows ?? []) as Record<string, unknown>[]).map(dependencyFromRow));
    await loadOutcomes();
    setLoading(false);
  }, [supabase, loadOutcomes]);

  useEffect(() => { void load(); }, [load]);

  async function addTask(draft: string | TaskDraft, sourceEventId?: string | null) {
    const input: TaskDraft = typeof draft === 'string' ? { title: draft } : draft;
    const title = input.title.trim();
    if (!title) return null;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;

    const { data, error } = await insertTask(supabase, userData.user.id, { ...input, title }, sourceEventId);
    if (error) { console.error('addTask:', error.message); return null; }
    if (data) setTasks((prev) => [data as Task, ...prev]);
    return (data as Task) ?? null;
  }

  async function createList(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('task_lists')
      .insert({ user_id: userData.user.id, name: trimmed, uid: newListUid() })
      .select()
      .single();
    if (error) { console.error('createList:', error.message); return null; }
    if (data) setLists((prev) => [...prev, data as TaskList].sort((a, b) => a.name.localeCompare(b.name)));
    return (data as TaskList) ?? null;
  }

  async function toggleDone(task: Task) {
    const completing = task.status !== 'COMPLETED';
    const now = new Date().toISOString();
    const patch = completing
      ? { done: true, status: 'COMPLETED' as const, completed_at: now, closed_at: now, percent_complete: 100, sequence: (task.sequence ?? 0) + 1 }
      : { done: false, status: 'NEEDS-ACTION' as const, completed_at: null, closed_at: null, outcome_note: null, percent_complete: 0, sequence: (task.sequence ?? 0) + 1 };
    const { data } = await supabase.from('tasks').update(patch).eq('id', task.id).select().single();
    if (data) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? (data as Task) : t)));
      if (completing) track('task.complete');
      void loadOutcomes();
    }
  }

  /** Keeps `done`/`percent_complete`/`completed_at`/`closed_at` consistent with `status`. */
  function normalizeStatusPatch(patch: Partial<Task>, current: Task): Partial<Task> {
    const next = { ...patch };
    if (patch.status && patch.status !== current.status) {
      if (patch.status === 'COMPLETED') {
        next.done = true;
        next.percent_complete = 100;
        next.completed_at = patch.completed_at ?? new Date().toISOString();
        next.closed_at = patch.closed_at ?? new Date().toISOString();
      } else if (patch.status === 'CANCELLED') {
        next.done = false;
        next.percent_complete = 0;
        next.completed_at = null;
        next.closed_at = patch.closed_at ?? new Date().toISOString();
      } else {
        next.done = false;
        next.percent_complete = patch.percent_complete ?? 0;
        next.completed_at = null;
        next.closed_at = null;
        if (current.status === 'COMPLETED' || current.status === 'CANCELLED') next.outcome_note = null;
      }
    }
    return next;
  }

  async function updateTask(id: string, titleOrPatch: string | Partial<Task>) {
    const current = tasks.find((t) => t.id === id);
    if (!current) return null;
    let patch: Partial<Task> = typeof titleOrPatch === 'string' ? { title: titleOrPatch } : titleOrPatch;
    if (patch.title != null) patch = { ...patch, title: patch.title.trim() };
    if (patch.title === '') return null;
    patch = normalizeStatusPatch(patch, current);
    const changed = SEQUENCE_FIELDS.some((k) => k in patch && patch[k] !== current[k]);
    if (changed && patch.sequence === undefined) patch = { ...patch, sequence: (current.sequence ?? 0) + 1 };

    let { data, error } = await supabase.from('tasks').update(patch).eq('id', id).select().single();
    if (isMissingColumnError(error)) {
      const fallback = withoutOptional(patch as Record<string, unknown>);
      if (Object.keys(fallback).length === 0) { console.error('updateTask: run `supabase db push` (missing column)'); return null; }
      ({ data, error } = await supabase.from('tasks').update(fallback).eq('id', id).select().single());
    }
    if (error) { console.error('updateTask:', error.message); return null; }
    if (data) setTasks((prev) => prev.map((x) => (x.id === id ? (data as Task) : x)));
    if (patch.status !== undefined && patch.status !== current.status) void loadOutcomes();
    if ('outcome_note' in patch) void loadOutcomes();
    return (data as Task) ?? null;
  }

  async function removeTask(id: string) {
    await supabase.from('tasks').delete().eq('id', id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setOutcomes((prev) => prev.filter((o) => o.task_id !== id));
    setDependencies((prev) => prev.filter((d) => d.task_id !== id && d.depends_on_task_id !== id));
  }

  async function addDependency(
    taskId: string,
    dependsOnTaskId: string,
    kind: TaskDependencyKind = 'hard',
    note: string | null = null,
  ): Promise<{ ok: boolean; error?: string }> {
    if (taskId === dependsOnTaskId) return { ok: false, error: 'A task cannot depend on itself.' };
    if (dependencies.some((d) => d.task_id === taskId && d.depends_on_task_id === dependsOnTaskId)) {
      return { ok: false, error: 'That dependency already exists.' };
    }
    if (createsDependencyCycle(taskId, dependsOnTaskId, dependencies)) {
      return { ok: false, error: 'That dependency would create a cycle.' };
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return { ok: false, error: 'Not signed in.' };
    const { data, error } = await supabase
      .from('task_dependencies')
      .insert({
        user_id: userData.user.id,
        task_id: taskId,
        depends_on_task_id: dependsOnTaskId,
        kind,
        note: note?.trim() || null,
      })
      .select()
      .single();
    if (error) {
      console.error('addDependency:', error.message);
      return { ok: false, error: error.message };
    }
    setDependencies((prev) => [...prev, dependencyFromRow(data as Record<string, unknown>)]);
    track('task.dependency.add');
    return { ok: true };
  }

  async function updateDependency(
    id: string,
    patch: { kind?: TaskDependencyKind; note?: string | null; waived?: boolean },
  ): Promise<{ ok: boolean; error?: string }> {
    const row: Record<string, unknown> = {};
    if (patch.kind !== undefined) row.kind = patch.kind;
    if ('note' in patch) row.note = patch.note?.trim() || null;
    if (patch.waived !== undefined) row.waived_at = patch.waived ? new Date().toISOString() : null;
    if (Object.keys(row).length === 0) return { ok: true };
    const { data, error } = await supabase
      .from('task_dependencies')
      .update(row)
      .eq('id', id)
      .select()
      .single();
    if (error) {
      console.error('updateDependency:', error.message);
      return { ok: false, error: error.message };
    }
    const updated = dependencyFromRow(data as Record<string, unknown>);
    setDependencies((prev) => prev.map((d) => (d.id === id ? updated : d)));
    if (patch.waived !== undefined) track('task.dependency.waive');
    else track('task.dependency.update');
    return { ok: true };
  }

  async function removeDependency(id: string): Promise<{ ok: boolean; error?: string }> {
    const { error } = await supabase.from('task_dependencies').delete().eq('id', id);
    if (error) {
      console.error('removeDependency:', error.message);
      return { ok: false, error: error.message };
    }
    setDependencies((prev) => prev.filter((d) => d.id !== id));
    track('task.dependency.remove');
    return { ok: true };
  }

  /** Archive/restore a task (archive is not delete; outcome history is retained). */
  async function setTaskArchived(id: string, archived: boolean) {
    const { data, error } = await apiSetTaskArchived(supabase, id, archived);
    if (error) { console.error('setTaskArchived:', error.message); return null; }
    if (data) setTasks((prev) => prev.map((x) => (x.id === id ? (data as Task) : x)));
    return (data as Task) ?? null;
  }

  /**
   * Imports parsed VTODOs. Idempotent: skips UIDs that already exist, and
   * links `RELATED-TO;RELTYPE=PARENT` subtasks after parents are inserted.
   */
  async function importVTodos(todos: ParsedVTodo[]) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return { imported: 0, skipped: todos.length, dependenciesImported: 0 };

    const { data: existingRows } = await supabase.from('tasks').select('id,uid').limit(20000);
    const uidToId = new Map<string, string>(
      ((existingRows ?? []) as { id: string; uid: string }[]).map((r) => [r.uid, r.id]),
    );

    const fresh = todos.filter((t) => !uidToId.has(t.uid));
    let imported = 0;

    // Parents first, so subtasks can reference them.
    const sorted = [...fresh].sort((a, b) => Number(Boolean(a.parentUid)) - Number(Boolean(b.parentUid)));

    for (const todo of sorted) {
      const created = await addTask({
        uid: todo.uid,
        title: todo.title,
        notes: todo.notes ?? null,
        due_at: todo.due ?? null,
        due_all_day: todo.dueAllDay ?? false,
        dtstart_at: todo.dtstart ?? null,
        dtstart_all_day: todo.dtstartAllDay ?? false,
        priority: todo.priority ?? 0,
        status: todo.status ?? (todo.completedAt ? 'COMPLETED' : 'NEEDS-ACTION'),
        percent_complete: todo.percentComplete ?? (todo.completedAt ? 100 : 0),
        completed_at: todo.completedAt ?? null,
        parent_id: todo.parentUid ? uidToId.get(todo.parentUid) ?? null : null,
      });
      if (created) {
        imported++;
        uidToId.set(todo.uid, created.id);
      }
    }

    // Dependencies are resolved after every VTODO exists (including imported
    // references to already-present tasks). Hard edges win when a file carries
    // both DEPENDS-ON and FINISHTOSTART for the same pair.
    let dependenciesImported = 0;
    const planned = [...dependencies];
    for (const edge of dependencyEdgesFromParsed(todos, uidToId)) {
      if (planned.some((d) => d.task_id === edge.blockedId && d.depends_on_task_id === edge.prerequisiteId)) continue;
      if (createsDependencyCycle(edge.blockedId, edge.prerequisiteId, planned)) continue;
      const { data, error } = await supabase
        .from('task_dependencies')
        .insert({
          user_id: userData.user.id,
          task_id: edge.blockedId,
          depends_on_task_id: edge.prerequisiteId,
          kind: edge.kind,
        })
        .select()
        .single();
      if (error) {
        console.error('importVTodos dependency:', error.message);
        continue;
      }
      const row = dependencyFromRow(data as Record<string, unknown>);
      planned.push(row);
      setDependencies((prev) => [...prev, row]);
      dependenciesImported++;
    }

    return { imported, skipped: todos.length - imported, dependenciesImported };
  }

  async function linkTaskToGoal(taskId: string, goalId: string): Promise<boolean> {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return false;
    const targetGoalId = canonicalGoalIdForLineage(goalId, indexGoalLineages(goals));
    const { error } = await supabase
      .from('goal_tasks')
      .upsert(
        { user_id: userData.user.id, goal_id: targetGoalId, task_id: taskId },
        { onConflict: 'goal_id,task_id', ignoreDuplicates: true },
      );
    if (error) { console.error('linkTaskToGoal:', error.message); return false; }
    setLinks((prev) =>
      prev.some((l) => l.goal_id === targetGoalId && l.task_id === taskId)
        ? prev
        : [...prev, { user_id: userData.user.id, goal_id: targetGoalId, task_id: taskId, created_at: new Date().toISOString() }],
    );
    track('task.link');
    return true;
  }

  async function unlinkTaskFromGoal(taskId: string, goalId: string): Promise<boolean> {
    const versions = lineageVersionsForGoalId(goalId, indexGoalLineages(goals));
    const versionIds = versions.length > 0 ? versions.map((g) => g.id) : [goalId];
    const versionSet = new Set(versionIds);
    const { error } = await supabase
      .from('goal_tasks')
      .delete()
      .in('goal_id', versionIds)
      .eq('task_id', taskId);
    if (error) { console.error('unlinkTaskFromGoal:', error.message); return false; }
    setLinks((prev) => prev.filter((l) => !(versionSet.has(l.goal_id) && l.task_id === taskId)));
    track('task.unlink');
    return true;
  }

  /** Goal-style carry-over: move an overdue open task's due date to today. */
  async function carryOverTask(task: Task) {
    if (!task.due_at) return null;
    const row = await updateTask(task.id, { due_at: nextTaskDueToday(task.due_at) });
    if (row) track('task.carryover');
    return row;
  }

  /** Goal-style failed lifecycle mapped to CalDAV CANCELLED. */
  async function failTask(task: Task) {
    const row = await updateTask(task.id, taskStatusPatch(task, 'CANCELLED'));
    if (row) track('task.fail');
    return row;
  }

  async function resetTask(task: Task) {
    const row = await updateTask(task.id, taskStatusPatch(task, 'NEEDS-ACTION'));
    if (row) track('task.reset');
    return row;
  }

  /**
   * Convert a task into today's goal (copying title/notes, explicit status
   * mapping) and link the new goal back to the task. Attachments are copied by
   * the view via `useAttachments.copyForEntity` so storage/quota stay there.
   */
  async function promoteToGoal(task: Task) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    // find max position for today
    const { data: existing } = await supabase.from('goals').select('position').eq('date', today()).order('position', { ascending: false }).limit(1);
    const pos = ((existing?.[0]?.position as number | undefined) ?? -1) + 1;
    const { data, error } = await supabase
      .from('goals')
      .insert({
        user_id: userData.user.id,
        date: today(),
        title: task.title,
        notes: task.notes,
        status: taskStatusToGoalStatus(task.status),
        position: pos,
      })
      .select()
      .single();
    if (error) { console.error('promoteToGoal:', error.message); return null; }
    const goal = data as Goal;
    setGoals((prev) => [goal, ...prev.filter((g) => g.id !== goal.id)]);
    const targetGoalId = canonicalGoalIdForLineage(goal.id, indexGoalLineages([goal, ...goals]));
    const { error: linkError } = await supabase
      .from('goal_tasks')
      .insert({ user_id: userData.user.id, goal_id: targetGoalId, task_id: task.id });
    if (linkError) {
      console.error('promoteToGoal link:', linkError.message);
    } else {
      setLinks((prev) => [
        ...prev.filter((l) => !(l.goal_id === targetGoalId && l.task_id === task.id)),
        { user_id: userData.user.id, goal_id: targetGoalId, task_id: task.id, created_at: new Date().toISOString() },
      ]);
    }
    track('task.convert_to_goal');
    return goal;
  }

  return {
    tasks,
    lists,
    goals,
    links,
    outcomes,
    dependencies,
    loading,
    addTask,
    createList,
    toggleDone,
    updateTask,
    removeTask,
    setTaskArchived,
    loadOutcomes,
    importVTodos,
    addDependency,
    updateDependency,
    removeDependency,
    linkTaskToGoal,
    unlinkTaskFromGoal,
    carryOverTask,
    failTask,
    resetTask,
    promoteToGoal,
    reload: load,
  };
}
