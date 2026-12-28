/**
 * Pure task ↔ calendar-entry conversion builders.
 *
 * Moving between categories keeps title, notes, privacy and scheduling:
 * - task → event: start/end (or date-only due) become an appointment/key date
 * - event → task: all-day spans become date-only start/due; timed entries keep start/end
 *
 * Attachments and entity deletion/copying are handled by the UI hooks.
 */
import { isPrivacyLevel, type EventKind, type PrivacyLevel } from './schedule';

export type ConversionPrivacy = PrivacyLevel;

export type TaskLikeForEvent = {
  title: string;
  notes: string | null;
  dtstart_at?: string | null;
  dtstart_all_day?: boolean | null;
  due_at?: string | null;
  due_all_day?: boolean | null;
  privacy?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
};

export type EventDraftFields = {
  title: string;
  notes: string | null;
  kind: EventKind;
  occurred_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  recurrence: null;
  privacy: ConversionPrivacy;
};

export type EventLikeForTask = {
  title: string;
  notes: string | null;
  occurred_at: string;
  ends_at?: string | null;
  all_day?: boolean | null;
  privacy?: string | null;
};

export type TaskDraftFields = {
  title: string;
  notes: string | null;
  dtstart_at: string | null;
  dtstart_all_day: boolean;
  due_at: string | null;
  due_all_day: boolean;
  privacy: ConversionPrivacy;
};

const privacyOf = (value: unknown): ConversionPrivacy => (isPrivacyLevel(value) ? value : 'full');

function localDayParts(iso: string) {
  const d = new Date(iso);
  return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
}

function localStartOfDay(iso: string): string {
  const { y, m, d } = localDayParts(iso);
  return new Date(y, m, d, 0, 0, 0, 0).toISOString();
}

function localEndOfDay(iso: string): string {
  const { y, m, d } = localDayParts(iso);
  return new Date(y, m, d, 23, 59, 0, 0).toISOString();
}

function localDaySerial(iso: string): number {
  const { y, m, d } = localDayParts(iso);
  return Math.round(Date.UTC(y, m, d) / 86400000);
}

/** Task → appointment/key-date draft (no DB side effects). */
export function taskToEventDraft(
  task: TaskLikeForEvent,
  opts: { kind?: EventKind; now?: Date } = {},
): EventDraftFields {
  const kind = opts.kind ?? 'appointment';
  const privacy = privacyOf(task.privacy);
  const base = {
    title: task.title,
    notes: task.notes,
    kind,
    location: null,
    recurrence: null,
    privacy,
  } as const;

  if (task.dtstart_at) {
    const allDay = task.dtstart_all_day === true;
    const start = allDay ? localStartOfDay(task.dtstart_at) : task.dtstart_at;
    const dueMs = task.due_at ? Date.parse(task.due_at) : NaN;
    const startMs = Date.parse(start);
    const hasEnd = task.due_at && Number.isFinite(dueMs) && dueMs > startMs;
    const end = hasEnd
      ? allDay
        ? localEndOfDay(task.due_at as string)
        : (task.due_at as string)
      : null;
    return { ...base, occurred_at: start, ends_at: end, all_day: allDay };
  }

  if (task.due_at) {
    const allDay = task.due_all_day === true;
    if (allDay) {
      return {
        ...base,
        occurred_at: localStartOfDay(task.due_at),
        ends_at: localEndOfDay(task.due_at),
        all_day: true,
      };
    }
    return { ...base, occurred_at: task.due_at, ends_at: null, all_day: false };
  }

  // Undated historical task: preserve it as a timed entry at completion/creation time.
  const fallback = task.completed_at ?? task.created_at ?? (opts.now ?? new Date()).toISOString();
  return { ...base, occurred_at: fallback, ends_at: null, all_day: false };
}

/** Event → task draft (no DB side effects). */
export function eventToTaskDraft(event: EventLikeForTask): TaskDraftFields {
  const privacy = privacyOf(event.privacy);
  const base = { title: event.title, notes: event.notes, privacy };
  if (event.all_day) {
    const startDay = localStartOfDay(event.occurred_at);
    if (event.ends_at && localDaySerial(event.ends_at) > localDaySerial(event.occurred_at)) {
      return {
        ...base,
        dtstart_at: startDay,
        dtstart_all_day: true,
        due_at: localEndOfDay(event.ends_at),
        due_all_day: true,
      };
    }
    // Single-day all-day event → a date-only task due that day.
    return {
      ...base,
      dtstart_at: null,
      dtstart_all_day: false,
      due_at: localEndOfDay(event.occurred_at),
      due_all_day: true,
    };
  }
  const endMs = event.ends_at ? Date.parse(event.ends_at) : NaN;
  const startMs = Date.parse(event.occurred_at);
  const hasEnd = !!event.ends_at && Number.isFinite(endMs) && endMs > startMs;
  return {
    ...base,
    dtstart_at: event.occurred_at,
    dtstart_all_day: false,
    due_at: hasEnd ? (event.ends_at as string) : null,
    due_all_day: false,
  };
}
