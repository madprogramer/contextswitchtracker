import type { createClient } from '@/lib/supabase/client';
import type { EventRecurrence, EventKind, PrivacyLevel } from '@/lib/utils/schedule';

type Supabase = ReturnType<typeof createClient>;

export type CalendarEventDraft = {
  title: string;
  notes?: string | null;
  kind: EventKind;
  occurred_at: string;
  ends_at?: string | null;
  all_day?: boolean;
  location?: string | null;
  recurrence?: EventRecurrence | null;
  privacy?: PrivacyLevel;
  /** Provenance: task this entry was converted from (non-destructive task → event). */
  source_task_id?: string | null;
};

export type CalendarEventPatch = Partial<CalendarEventDraft>;

export async function insertCalendarEvent(supabase: Supabase, userId: string, draft: CalendarEventDraft) {
  return supabase
    .from('events')
    .insert({
      user_id: userId,
      title: draft.title.trim(),
      notes: draft.notes?.trim() || null,
      kind: draft.kind,
      occurred_at: draft.occurred_at,
      ends_at: draft.ends_at ?? null,
      all_day: draft.all_day ?? false,
      location: draft.location?.trim() || null,
      recurrence: draft.recurrence ?? null,
      privacy: draft.privacy ?? 'full',
      source_task_id: draft.source_task_id ?? null,
    })
    .select()
    .single();
}

export async function updateCalendarEvent(supabase: Supabase, id: string, patch: CalendarEventPatch) {
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) row.title = patch.title.trim();
  if (patch.notes !== undefined) row.notes = patch.notes?.trim() || null;
  if (patch.kind !== undefined) row.kind = patch.kind;
  if (patch.occurred_at !== undefined) row.occurred_at = patch.occurred_at;
  if (patch.ends_at !== undefined) row.ends_at = patch.ends_at;
  if (patch.all_day !== undefined) row.all_day = patch.all_day;
  if (patch.location !== undefined) row.location = patch.location?.trim() || null;
  if (patch.recurrence !== undefined) row.recurrence = patch.recurrence;
  if (patch.privacy !== undefined) row.privacy = patch.privacy;
  if (patch.source_task_id !== undefined) row.source_task_id = patch.source_task_id;
  return supabase.from('events').update(row).eq('id', id).select().single();
}

export async function deleteCalendarEvent(supabase: Supabase, id: string) {
  return supabase.from('events').delete().eq('id', id);
}
