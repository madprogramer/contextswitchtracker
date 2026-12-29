import type { createClient } from '@/lib/supabase/client';
import type { ScheduleEvent, ScheduleTask } from '@/lib/utils/schedule';
import { eventToTaskDraft, taskToEventDraft } from '@/lib/utils/calendarConversion';
import { inferCategoryTagMatrix, suggestListIdForTags, tagIdsForList, type CategoryTagMatrix } from '@/lib/utils/categoryMatrix';
import { insertTask, setTaskArchived } from '@/features/tasks/api';
import { deleteCalendarEvent, insertCalendarEvent } from './api';

type Supabase = ReturnType<typeof createClient>;

export type AttachmentOps = {
  copyForEntity: (
    from: { type: 'task' | 'event' | 'goal'; id: string },
    to: { type: 'task' | 'event' | 'goal'; id: string },
  ) => Promise<string[]>;
  removeForEntity: (entity: { type: 'task' | 'event' | 'goal'; id: string }) => Promise<string[]>;
};

export type ConversionResult = { taskId?: string; eventId?: string; listId?: string | null; error: string | null };

/**
 * Non-destructive task → event conversion.
 *
 * - Creates a linked calendar entry (`events.source_task_id = task.id`) with
 *   title/notes/schedule/privacy carried over.
 * - Copies attachments to the event and keeps the source task's attachments.
 * - Archives the task (`archived_at`) instead of deleting it so outcome history,
 *   provenance and restore remain; active lists/calendar hide archived tasks.
 * - Rollback removes the new event + copied attachments on failure.
 */
export async function convertTaskToEventLink(
  supabase: Supabase,
  userId: string,
  task: ScheduleTask,
  attachments: AttachmentOps,
): Promise<ConversionResult> {
  const draft = taskToEventDraft({
    title: task.title,
    notes: task.notes,
    dtstart_at: task.dtstart,
    dtstart_all_day: task.dtstartAllDay,
    due_at: task.due,
    due_all_day: task.dueAllDay,
    privacy: task.privacy,
    completed_at: task.completedAt,
    created_at: task.createdAt,
  });
  const { data: created, error } = await insertCalendarEvent(supabase, userId, { ...draft, source_task_id: task.id });
  if (error || !created) return { error: error?.message ?? 'Could not create the calendar entry.' };
  const eventId = (created as { id: string }).id;

  const rollback = async () => {
    await attachments.removeForEntity({ type: 'event', id: eventId });
    await deleteCalendarEvent(supabase, eventId);
  };

  const copyErrs = await attachments.copyForEntity({ type: 'task', id: task.id }, { type: 'event', id: eventId });
  if (copyErrs.length > 0) {
    await rollback();
    return { error: `Could not copy attachments: ${copyErrs.join(' · ')}` };
  }

  const archived = await setTaskArchived(supabase, task.id, true);
  if (archived.error || !archived.data) {
    await rollback();
    return { error: archived.error?.message ?? 'Could not archive the task after converting.' };
  }

  return { eventId, error: null };
}

export type TaskListOption = { id: string; name: string };

/**
 * Infers a suggested task list for an event from tags already on it using the
 * inferred category ↔ timeline-tag matrix (name/category overlap + provenance
 * co-occurrence from previously linked tasks). Advisory only.
 */
export async function suggestTaskListForEvent(
  supabase: Supabase,
  eventId: string,
): Promise<{ listId: string | null; matrix: CategoryTagMatrix; tags: { id: string; name: string; category?: string | null }[]; lists: TaskListOption[] }> {
  const [{ data: listRows }, { data: tagRows }, { data: taskRows }, { data: eventTagRows }, { data: thisEventTags }] = await Promise.all([
    supabase.from('task_lists').select('id,name').order('name', { ascending: true }),
    supabase.from('tags').select('id,name,category').order('name', { ascending: true }),
    supabase.from('tasks').select('list_id,source_event_id').not('source_event_id', 'is', null).limit(5000),
    supabase.from('event_tags').select('event_id,tag_id').limit(5000),
    supabase.from('event_tags').select('tag_id').eq('event_id', eventId),
  ]);
  const lists = ((listRows ?? []) as TaskListOption[]).map((l) => ({ id: l.id, name: l.name }));
  const tags = ((tagRows ?? []) as { id: string; name: string; category: string | null }[]);
  const matrix = inferCategoryTagMatrix(
    tags,
    lists,
    (taskRows ?? []) as { list_id?: string | null; source_event_id?: string | null }[],
    (eventTagRows ?? []) as { event_id: string; tag_id: string }[],
  );
  const eventTagIds = ((thisEventTags ?? []) as { tag_id: string }[]).map((r) => r.tag_id);
  return { listId: suggestListIdForTags(eventTagIds, matrix, lists), matrix, tags, lists };
}

/** Related timeline tags for a selected task list (used when promoting an outcome to evidence). */
export function relatedTagIdsForList(matrix: CategoryTagMatrix, listId: string | null | undefined): string[] {
  return tagIdsForList(listId, matrix);
}

/**
 * Non-destructive event → task conversion.
 *
 * - Creates a linked task (`tasks.source_event_id = event.id`) using the
 *   inferred list suggestion when available.
 * - Copies attachments to the new task and keeps the event and its attachments.
 * - Keeps the timeline event (evidence) intact; Calendar coalesces the pair.
 */
export async function convertEventToTaskLink(
  supabase: Supabase,
  userId: string,
  event: ScheduleEvent,
  attachments: AttachmentOps,
  opts: { listId?: string | null; inferList?: boolean } = {},
): Promise<ConversionResult> {
  const draft = eventToTaskDraft({
    title: event.title,
    notes: event.notes,
    occurred_at: event.start,
    ends_at: event.end ?? null,
    all_day: event.allDay,
    privacy: event.privacy,
  });
  let listId = opts.listId ?? null;
  if (opts.listId === undefined && opts.inferList !== false) {
    try {
      listId = (await suggestTaskListForEvent(supabase, event.id)).listId;
    } catch {
      listId = null;
    }
  }
  const { data: created, error } = await insertTask(supabase, userId, {
    ...draft,
    list_id: listId,
    source_event_id: event.id,
  });
  if (error || !created) return { listId, error: error?.message ?? 'Could not create the linked task.' };
  const taskId = (created as { id: string }).id;

  const copyErrs = await attachments.copyForEntity({ type: 'event', id: event.id }, { type: 'task', id: taskId });
  if (copyErrs.length > 0) {
    await attachments.removeForEntity({ type: 'task', id: taskId });
    await supabase.from('tasks').delete().eq('id', taskId);
    return { listId, error: `Could not copy attachments: ${copyErrs.join(' · ')}` };
  }
  return { taskId, listId, error: null };
}
