import type { createClient } from '@/lib/supabase/client';
import type { Task, TaskStatus } from './types';

type Supabase = ReturnType<typeof createClient>;

export function newTaskUid() {
  return `cst-task-${crypto.randomUUID()}@contextswitchtracker`;
}

/** Columns added by later migrations; dropped and retried if the DB doesn't have them yet. */
export const OPTIONAL_COLUMNS = ['due_all_day', 'dtstart_all_day', 'privacy'] as const;

export function isMissingColumnError(error: { code?: string; message: string } | null) {
  if (!error) return false;
  return (error.code === 'PGRST204' || error.code === '42703') && OPTIONAL_COLUMNS.some((c) => error.message.includes(c));
}

export function withoutOptional<T extends Record<string, unknown>>(row: T): T {
  const copy = { ...row };
  for (const c of OPTIONAL_COLUMNS) delete copy[c];
  return copy;
}

export type TaskDraft = {
  title: string;
  notes?: string | null;
  due_at?: string | null;
  due_all_day?: boolean;
  dtstart_at?: string | null;
  dtstart_all_day?: boolean;
  priority?: number;
  list_id?: string | null;
  status?: TaskStatus;
  percent_complete?: number;
  completed_at?: string | null;
  source_event_id?: string | null;
  uid?: string;
  parent_id?: string | null;
  privacy?: 'full' | 'partial' | 'busy';
};

/** Inserts a task (VTODO fields). Retries without optional columns if their migration isn't pushed yet. */
export async function insertTask(supabase: Supabase, userId: string, input: TaskDraft, sourceEventId?: string | null) {
  const row = {
    user_id: userId,
    uid: input.uid ?? newTaskUid(),
    title: input.title.trim(),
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
    due_all_day: input.due_all_day ?? false,
    dtstart_at: input.dtstart_at ?? null,
    dtstart_all_day: input.dtstart_all_day ?? false,
    privacy: input.privacy ?? 'full',
  };
  let { data, error } = await supabase.from('tasks').insert(row).select().single();
  if (isMissingColumnError(error)) {
    ({ data, error } = await supabase.from('tasks').insert(withoutOptional(row)).select().single());
  }
  return { data: data as Task | null, error };
}

/** Marks a task completed (or re-opens it), keeping done/percent/completed_at/sequence consistent. */
export async function setTaskCompleted(supabase: Supabase, task: Pick<Task, 'id' | 'sequence'>, completed: boolean) {
  const status: TaskStatus = completed ? 'COMPLETED' : 'NEEDS-ACTION';
  return supabase
    .from('tasks')
    .update({
      done: completed,
      status,
      completed_at: completed ? new Date().toISOString() : null,
      percent_complete: completed ? 100 : 0,
      sequence: (task.sequence ?? 0) + 1,
    })
    .eq('id', task.id)
    .select()
    .single();
}

/**
 * Patches scheduling fields of a task from outside the Tasks page (calendar view).
 * Bumps SEQUENCE and retries without optional columns if their migration isn't pushed yet.
 */
export async function updateTaskFields(
  supabase: Supabase,
  task: Pick<Task, 'id' | 'sequence'>,
  patch: Partial<Pick<Task, 'title' | 'due_at' | 'due_all_day' | 'dtstart_at' | 'dtstart_all_day' | 'privacy'>>,
) {
  const row = { ...patch, sequence: (task.sequence ?? 0) + 1 };
  let res = await supabase.from('tasks').update(row).eq('id', task.id).select().single();
  if (isMissingColumnError(res.error)) {
    res = await supabase.from('tasks').update(withoutOptional(row)).eq('id', task.id).select().single();
  }
  return res;
}
