import { toLocalDateString } from '@/lib/utils/date';
import {
  EVENT_DEFAULT_MINUTES,
  INTERRUPTION_DEFAULT_MINUTES,
  isOpenTask,
  type ScheduleItem,
  type ScheduleTask,
} from '@/lib/utils/schedule';

export type ExternalEvent = {
  uid: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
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
  source?: string;
};

const MIN = 60 * 1000;

/** Tasks are placed by start (else due); date-only values become all-day items. */
export function toCalItems(items: ScheduleItem[], externals: ExternalEvent[]): CalItem[] {
  const out: CalItem[] = [];
  for (const item of items) {
    if (item.kind === 'task') {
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
      });
      continue;
    }
    const start = new Date(item.start);
    const minutes = item.kind === 'interruption' ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES;
    out.push({
      key: `${item.kind}-${item.id}`,
      kind: item.kind,
      title: item.title,
      day: toLocalDateString(start),
      start,
      end: new Date(start.getTime() + minutes * MIN),
      allDay: false,
    });
  }
  for (const ev of externals) {
    const start = new Date(ev.start);
    out.push({
      key: `ext-${ev.subName}-${ev.uid}-${ev.start}`,
      kind: 'external',
      title: ev.title,
      day: toLocalDateString(start),
      start,
      end: ev.end ? new Date(ev.end) : new Date(start.getTime() + 60 * MIN),
      allDay: ev.allDay,
      source: ev.subName,
    });
  }
  return out.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title));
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
