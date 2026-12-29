import { toLocalDateString } from '@/lib/utils/date';
import {
  eventEnd,
  isOpenTask,
  type EventKind,
  type EventRecurrence,
  type ScheduleEvent,
  type ScheduleItem,
  type ScheduleTask,
} from '@/lib/utils/schedule';

export type ExternalEvent = {
  uid: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  /** All-day: calendar date (`YYYY-MM-DD`), zone-independent. */
  date?: string;
  recurring?: boolean;
  subName: string;
};

export type CalItemKind = 'task' | 'event' | 'interruption' | 'external';

/** One thing drawn in the calendar view (local time). */
export type CalItem = {
  key: string;
  kind: CalItemKind;
  title: string;
  /** Local `YYYY-MM-DD` the item is placed on. */
  day: string;
  start: Date;
  end: Date;
  allDay: boolean;
  /** Short label like "due", "starts". */
  label?: string;
  done?: boolean;
  task?: ScheduleTask;
  /** Underlying calendar entry (appointments/key dates/log events), when kind is `event`. */
  event?: ScheduleEvent;
  /** Provenance partner coalesced into this logical item (archived task on an event). */
  linkedTask?: ScheduleTask;
  /** Provenance partner coalesced into this logical item (event on a task). */
  linkedEvent?: ScheduleEvent;
  /** Which conversion produced the linked pair. */
  linkedKind?: 'task-from-event' | 'event-from-task';
  eventKind?: EventKind;
  location?: string | null;
  recurrence?: EventRecurrence | null;
  source?: string;
  /** Titles of external events this open, timed task overlaps (scheduling conflict). */
  conflicts?: string[];
};

const MIN = 60 * 1000;

/**
 * Tasks are placed by start (else due); date-only values become all-day items.
 *
 * Linked task ↔ event pairs coalesce to one logical item:
 * - event → task (active task with `sourceEventId`): the task is primary and the
 *   duplicate event is hidden, with `linkedEvent` attached for provenance.
 * - task → event (archived task referenced by `event.sourceTaskId`): the event is
 *   primary and carries `linkedTask` so lifecycle milestones/outcome stay visible.
 * Both rows stay intact in storage.
 */
export function toCalItems(
  items: ScheduleItem[],
  externals: ExternalEvent[],
  opts: { linkedTasks?: ScheduleTask[]; extraTasks?: ScheduleTask[] } = {},
): CalItem[] {
  const out: CalItem[] = [];
  const allTasks = [
    ...items.filter((i): i is ScheduleTask => i.kind === 'task'),
    ...(opts.linkedTasks ?? []),
    ...(opts.extraTasks ?? []),
  ];
  const taskById = new Map(allTasks.map((t) => [t.id, t]));
  const taskEvents = items.filter((i): i is ScheduleEvent => i.kind === 'event');
  // Only tasks actually rendered (source filter on, not archived) may suppress an event.
  // `opts.linkedTasks` exists to annotate events converted from archived tasks.
  const renderedTaskIds = new Set([
    ...items.filter((i): i is ScheduleTask => i.kind === 'task').map((t) => t.id),
    ...(opts.extraTasks ?? []).map((t) => t.id),
  ]);

  // Active tasks linked from an event: task primary, event suppressed.
  // Every occurrence of a recurring series is suppressed, not just the first.
  const suppressedEventIds = new Set<string>();
  const linkedEventByTask = new Map<string, ScheduleEvent>();
  for (const task of allTasks) {
    if (task.archivedAt || !renderedTaskIds.has(task.id)) continue;
    const linked = taskEvents.filter((e) =>
      (task.sourceEventId != null && (e.id === task.sourceEventId || e.seriesId === task.sourceEventId))
      || e.sourceTaskId === task.id,
    );
    if (linked.length === 0) continue;
    for (const event of linked) suppressedEventIds.add(event.id);
    linkedEventByTask.set(task.id, linked[0]);
  }

  for (const item of items) {
    if (item.kind === 'task') {
      // Archived tasks are represented by their converted event (if loaded).
      if (item.archivedAt) continue;
      const useStart = !!item.dtstart;
      const at = item.dtstart ?? item.due;
      if (!at) continue;
      const start = new Date(at);
      const allDay = useStart
        ? item.dtstartAllDay ?? (start.getHours() === 0 && start.getMinutes() === 0)
        : item.dueAllDay ?? (start.getHours() === 23 && start.getMinutes() === 59);
      let end = new Date(start.getTime() + 30 * MIN);
      if (useStart && item.due) {
        const due = new Date(item.due);
        if (due > start && toLocalDateString(due) === toLocalDateString(start)) end = due;
      }
      const linkedEvent = linkedEventByTask.get(item.id);
      out.push({
        key: `task-${item.id}`,
        kind: 'task',
        title: item.title,
        day: toLocalDateString(start),
        start,
        end,
        allDay,
        label: useStart ? (allDay ? 'starts' : undefined) : 'due',
        done: !isOpenTask(item),
        task: item,
        linkedEvent,
        linkedKind: linkedEvent ? (item.sourceEventId === linkedEvent.id || item.sourceEventId === linkedEvent.seriesId ? 'task-from-event' : 'event-from-task') : undefined,
      });
      continue;
    }
    if (item.kind === 'event' && suppressedEventIds.has(item.id)) continue;
    const linkedTaskCandidate = item.kind === 'event' && item.sourceTaskId ? taskById.get(item.sourceTaskId) : undefined;
    const linkedTask = linkedTaskCandidate?.archivedAt ? linkedTaskCandidate : undefined;
    const linkedMeta = linkedTask
      ? { linkedTask, linkedKind: 'event-from-task' as const }
      : {};
    const start = new Date(item.start);
    const eventKind = item.eventKind ?? 'log';
    if (item.allDay) {
      const startDay = toLocalDateString(start);
      const endDay = item.end ? toLocalDateString(new Date(item.end)) : startDay;
      const lastDay = endDay >= startDay ? endDay : startDay;
      const multiDay = lastDay > startDay;
      let day = startDay;
      let guard = 0;
      while (day <= lastDay && guard < 400) {
        const [y, m, d] = day.split('-').map(Number);
        const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
        const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
        out.push({
          key: multiDay ? `${item.kind}-${item.id}-${day}` : `${item.kind}-${item.id}`,
          kind: item.kind,
          title: item.title,
          day,
          start: dayStart,
          end: dayEnd,
          allDay: true,
          event: item,
          eventKind,
          location: item.location ?? null,
          recurrence: item.recurrence ?? item.seriesRecurrence ?? null,
          ...linkedMeta,
        });
        if (!multiDay) break;
        const next = new Date(y, m - 1, d + 1);
        day = toLocalDateString(next);
        guard++;
      }
      continue;
    }
    out.push({
      key: `${item.kind}-${item.id}`,
      kind: item.kind,
      title: item.title,
      day: toLocalDateString(start),
      start,
      end: eventEnd(item),
      allDay: false,
      event: item,
      eventKind,
      location: item.location ?? null,
      recurrence: item.recurrence ?? item.seriesRecurrence ?? null,
      ...linkedMeta,
    });
  }
  for (const ev of externals) {
    // All-day items are placed by their calendar date, timed ones in the viewer's zone.
    const start = ev.allDay && ev.date ? new Date(`${ev.date}T00:00:00`) : new Date(ev.start);
    out.push({
      key: `ext-${ev.subName}-${ev.uid}-${ev.start}`,
      kind: 'external',
      title: ev.title,
      day: ev.allDay && ev.date ? ev.date : toLocalDateString(start),
      start,
      end: ev.allDay ? new Date(start.getTime() + 24 * 60 * MIN) : ev.end ? new Date(ev.end) : new Date(start.getTime() + 60 * MIN),
      allDay: ev.allDay,
      label: ev.recurring ? '↻' : undefined,
      source: ev.subName,
    });
  }
  markConflicts(out);
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));
}

/** Flags open, timed tasks that overlap a timed external event (e.g. a work meeting). */
export function markConflicts(items: CalItem[]) {
  const externals = items.filter((i) => i.kind === 'external' && !i.allDay);
  if (externals.length === 0) return;
  for (const item of items) {
    if (item.kind !== 'task' || item.allDay || item.done) continue;
    const hits = externals.filter((x) => x.start < item.end && item.start < x.end).map((x) => x.title);
    if (hits.length > 0) item.conflicts = hits;
  }
}

export function groupByDay(items: CalItem[]): Map<string, CalItem[]> {
  const map = new Map<string, CalItem[]>();
  for (const item of items) map.set(item.day, [...(map.get(item.day) ?? []), item]);
  return map;
}

export type Positioned = { item: CalItem; lane: number; lanes: number };

/**
 * Side-by-side layout for overlapping timed items in one day: greedy lanes per
 * cluster of transitively overlapping items.
 */
export function layoutDay(items: CalItem[]): Positioned[] {
  const timed = items.filter((i) => !i.allDay).sort((a, b) => a.start.getTime() - b.start.getTime());
  const result: Positioned[] = [];
  let cluster: { item: CalItem; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const lanes = Math.max(1, laneEnds.length);
    for (const c of cluster) result.push({ item: c.item, lane: c.lane, lanes });
    cluster = [];
    laneEnds = [];
  };

  for (const item of timed) {
    const s = item.start.getTime();
    const e = Math.max(item.end.getTime(), s + 15 * MIN);
    if (cluster.length > 0 && s >= clusterEnd) flush();
    clusterEnd = cluster.length === 0 ? e : Math.max(clusterEnd, e);
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(e);
    } else {
      laneEnds[lane] = e;
    }
    cluster.push({ item, lane });
  }
  if (cluster.length > 0) flush();
  return result;
}

export function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function startOfWeek(d: Date) {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return addDays(day, -((day.getDay() + 6) % 7));
}

export function daysFrom(start: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => toLocalDateString(addDays(start, i)));
}
