/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { today } from '@/lib/utils/date';
import type { ParsedVTodo } from '@/lib/utils/vtodo';
import type { Task, TaskList, TaskStatus } from '../types';

export function newTaskUid() {
  return `cst-task-${crypto.randomUUID()}@contextswitchtracker`;
}

export function newListUid() {
  return `cst-list-${crypto.randomUUID()}@contextswitchtracker`;
}

export type TaskDraft = {
  title: string;
  notes?: string | null;
  due_at?: string | null;
  priority?: number;
  list_id?: string | null;
  status?: TaskStatus;
  percent_complete?: number;
  completed_at?: string | null;
  source_event_id?: string | null;
  uid?: string;
  parent_id?: string | null;
};

export function useTasks() {
  const supabase = createClient();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [{ data: rows }, { data: listRows }] = await Promise.all([
      supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('task_lists').select('*').order('name', { ascending: true }),
    ]);
    setTasks((rows ?? []) as Task[]);
    setLists((listRows ?? []) as TaskList[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  async function addTask(draft: string | TaskDraft, sourceEventId?: string | null) {
    const input: TaskDraft = typeof draft === 'string' ? { title: draft } : draft;
    const title = input.title.trim();
    if (!title) return null;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;

    const { data, error } = await supabase
      .from('tasks')
      .insert({
        user_id: userData.user.id,
        uid: input.uid ?? newTaskUid(),
        title,
        notes: input.notes?.trim() || null,
        due_at: input.due_at ?? null,
        priority: input.priority ?? 0,
        status: input.status ?? 'NEEDS-ACTION',
        percent_complete: input.percent_complete ?? 0,
        completed_at: input.completed_at ?? null,
        list_id: input.list_id ?? null,
        parent_id: input.parent_id ?? null,
        source_event_id: input.source_event_id ?? sourceEventId ?? null,
        done: (input.status ?? 'NEEDS-ACTION') === 'COMPLETED',
      })
      .select()
      .single();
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
    const patch = completing
      ? { done: true, status: 'COMPLETED' as const, completed_at: new Date().toISOString(), percent_complete: 100 }
      : { done: false, status: 'NEEDS-ACTION' as const, completed_at: null, percent_complete: 0 };
    const { data } = await supabase.from('tasks').update(patch).eq('id', task.id).select().single();
    if (data) setTasks((prev) => prev.map((t) => (t.id === task.id ? (data as Task) : t)));
  }

  /** Keeps `done`/`percent_complete`/`completed_at` consistent with `status`. */
  function normalizeStatusPatch(patch: Partial<Task>, current: Task): Partial<Task> {
    const next = { ...patch };
    if (patch.status && patch.status !== current.status) {
      if (patch.status === 'COMPLETED') {
        next.done = true;
        next.percent_complete = 100;
        next.completed_at = patch.completed_at ?? new Date().toISOString();
      } else {
        next.done = false;
        next.percent_complete = patch.percent_complete ?? 0;
        next.completed_at = null;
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

    const { data, error } = await supabase.from('tasks').update(patch).eq('id', id).select().single();
    if (error) { console.error('updateTask:', error.message); return null; }
    if (data) setTasks((prev) => prev.map((x) => (x.id === id ? (data as Task) : x)));
    return (data as Task) ?? null;
  }

  async function removeTask(id: string) {
    await supabase.from('tasks').delete().eq('id', id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }

  /**
   * Imports parsed VTODOs. Idempotent: skips UIDs that already exist, and
   * links `RELATED-TO;RELTYPE=PARENT` subtasks after parents are inserted.
   */
  async function importVTodos(todos: ParsedVTodo[]) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return { imported: 0, skipped: todos.length };

    const { data: existingRows } = await supabase.from('tasks').select('uid').limit(20000);
    const existing = new Set(((existingRows ?? []) as { uid: string }[]).map((r) => r.uid));

    const fresh = todos.filter((t) => !existing.has(t.uid));
    let imported = 0;
    const uidToId = new Map<string, string>();

    // Parents first, so subtasks can reference them.
    const sorted = [...fresh].sort((a, b) => Number(Boolean(a.parentUid)) - Number(Boolean(b.parentUid)));

    for (const todo of sorted) {
      const created = await addTask({
        uid: todo.uid,
        title: todo.title,
        notes: todo.notes ?? null,
        due_at: todo.due ?? null,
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

    return { imported, skipped: todos.length - imported };
  }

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
        status: 'pending',
        position: pos,
      })
      .select()
      .single();
    if (error) { console.error('promoteToGoal:', error.message); return null; }
    return data;
  }

  return {
    tasks,
    lists,
    loading,
    addTask,
    createList,
    toggleDone,
    updateTask,
    removeTask,
    importVTodos,
    promoteToGoal,
    reload: load,
  };
}
