/**
 * Schedule = tasks + timeline events + interruptions for a time window,
 * in a shape that can be rendered as iCalendar (feed, range export) or as
 * text/Markdown for pasting into chat/e-mail.
 *
 * Used both server-side (calendar feed) and client-side (Calendar page,
 * Dashboard), so it must stay free of Supabase/browser dependencies.
 */
import { buildCalendar, buildVEvent, escapeText, type CalendarOptions } from './ical';
import { buildVTodo, type VTodoStatus } from './vtodo';

/** Events/interruptions are point-in-time; until they get real durations (#5) they are exported as fixed blocks. */
export const EVENT_DEFAULT_MINUTES = 30;
export const INTERRUPTION_DEFAULT_MINUTES = 15;

/**
 * Calendar feed window (days). Subscribers mostly care about recent + upcoming
 * items; override per URL with `?past=&future=`. Open tasks are always included.
 */
export const FEED_WINDOW = {
  pastDefault: 30,
  pastMax: 365,
  futureDefault: 180,
  futureMax: 730,
} as const;

export type ScheduleEvent = {
  kind: 'event' | 'interruption';
  id: string;
  title: string;
  notes: string | null;
  start: string;
  updatedAt?: string | null;
};

export type ScheduleTask = {
  kind: 'task';
  id: string;
  uid: string;
  title: string;
  notes: string | null;
  dtstart: string | null;
  due: string | null;
  priority: number | null;
  status: VTodoStatus;
  percentComplete: number | null;
  completedAt: string | null;
  sequence: number | null;
  sourceEventId?: string | null;
  updatedAt?: string | null;
};

export type ScheduleItem = ScheduleEvent | ScheduleTask;

/* ---------- row mappers (accept loosely-typed Supabase rows) ---------- */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

export const EVENT_COLUMNS = 'id,title,notes,occurred_at,updated_at';
export const TASK_COLUMNS =
  'id,uid,title,notes,dtstart_at,due_at,priority,status,percent_complete,completed_at,sequence,source_event_id,updated_at';

export function eventFromRow(row: Row, kind: 'event' | 'interruption' = 'event'): ScheduleEvent {
  return {
    kind,
    id: String(row.id),
    title: str(row.title) ?? '',
    notes: str(row.notes),
    start: str(row.occurred_at) ?? new Date(0).toISOString(),
    updatedAt: str(row.updated_at),
  };
}

export function taskFromRow(row: Row): ScheduleTask {
  const completedAt = str(row.completed_at);
  return {
    kind: 'task',
    id: String(row.id),
    uid: str(row.uid) || `cst-task-${String(row.id)}@contextswitchtracker`,
    title: str(row.title) ?? '',
    notes: str(row.notes),
    dtstart: str(row.dtstart_at),
    due: str(row.due_at),
    priority: num(row.priority),
    status: ((str(row.status) as VTodoStatus | null) ?? (completedAt ? 'COMPLETED' : 'NEEDS-ACTION')),
    percentComplete: num(row.percent_complete),
    completedAt,
    sequence: num(row.sequence),
    sourceEventId: str(row.source_event_id),
    updatedAt: str(row.updated_at),
  };
}

export function isOpenTask(t: ScheduleTask) {
  return t.status !== 'COMPLETED' && t.status !== 'CANCELLED';
}

/** The instant a schedule item is placed at (tasks: start, else due). Null = unscheduled task. */
export function itemTime(item: ScheduleItem): string | null {
  if (item.kind === 'task') return item.dtstart ?? item.due;
  return item.start;
}

export function sortSchedule(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((a, b) => {
    const ta = itemTime(a);
    const tb = itemTime(b);
    if (ta && tb) return ta.localeCompare(tb);
    if (ta) return -1;
    if (tb) return 1;
    return a.title.localeCompare(b.title);
  });
}

/* ---------- iCalendar ---------- */

export type ScheduleICSOptions = CalendarOptions & {
  includeNotes?: boolean;
};

export function scheduleToICS(items: ScheduleItem[], opts: ScheduleICSOptions = {}): string {
  const includeNotes = opts.includeNotes ?? true;
  const components = items.map((item) => {
    if (item.kind === 'task') {
      return buildVTodo({
        uid: item.uid,
        title: item.title,
        notes: includeNotes ? item.notes : null,
        dtstart: item.dtstart,
        due: item.due,
        priority: item.priority,
        status: item.status,
        percentComplete: item.percentComplete,
        completedAt: item.completedAt,
        sequence: item.sequence ?? 0,
        dtstamp: item.updatedAt,
        extra: item.sourceEventId ? [`X-CST-SOURCE-EVENT:${escapeText(item.sourceEventId)}`] : undefined,
      });
    }
    const interruption = item.kind === 'interruption';
    return buildVEvent({
      uid: `cst-${item.kind}-${item.id}@contextswitchtracker`,
      title: interruption ? `[Interruption] ${item.title}` : item.title,
      description: includeNotes ? item.notes : null,
      start: item.start,
      defaultDurationMinutes: interruption ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES,
      dtstamp: item.updatedAt,
    });
  });
  return buildCalendar(components, opts);
}

/* ---------- text / Markdown (runs in the viewer's local time zone) ---------- */

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Tasks entered with a date only are stored as 23:59 local ("end of day"). */
function isEndOfDay(d: Date) {
  return d.getHours() === 23 && d.getMinutes() === 59;
}

function describe(item: ScheduleItem, markdown: boolean): string {
  if (item.kind === 'task') {
    const done = !isOpenTask(item);
    const box = markdown ? (done ? '[x] ' : '[ ] ') : done ? '(done) ' : '';
    const when = (() => {
      if (item.dtstart) return localTime(new Date(item.dtstart));
      if (item.due) {
        const d = new Date(item.due);
        return isEndOfDay(d) ? 'due' : `due ${localTime(d)}`;
      }
      return '';
    })();
    const prio = item.priority && item.priority > 0 ? ` (P${item.priority})` : '';
    return `${box}${when ? `${when} ` : ''}${item.title}${prio}`;
  }
  const start = new Date(item.start);
  const end = new Date(
    start.getTime() + (item.kind === 'interruption' ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES) * 60000,
  );
  const label = item.kind === 'interruption' ? '[Interruption] ' : '';
  return `${localTime(start)}–${localTime(end)} ${label}${item.title}`;
}

export type ScheduleTextOptions = {
  format: 'text' | 'markdown';
  title?: string;
  includeNotes?: boolean;
};

export function scheduleToText(items: ScheduleItem[], opts: ScheduleTextOptions): string {
  const markdown = opts.format === 'markdown';
  const lines: string[] = [];
  if (opts.title) lines.push(markdown ? `# ${opts.title}` : opts.title, '');

  const scheduled = new Map<string, ScheduleItem[]>();
  const unscheduled: ScheduleItem[] = [];
  for (const item of sortSchedule(items)) {
    const t = itemTime(item);
    if (!t) {
      unscheduled.push(item);
      continue;
    }
    const key = localDate(new Date(t));
    scheduled.set(key, [...(scheduled.get(key) ?? []), item]);
  }

  const pushItem = (item: ScheduleItem) => {
    lines.push(`${markdown ? '- ' : '  '}${describe(item, markdown).replace(/\n/g, ' ')}`);
    if (opts.includeNotes && item.notes) {
      for (const noteLine of item.notes.split(/\r?\n/)) lines.push(markdown ? `  > ${noteLine}` : `      ${noteLine}`);
    }
  };

  for (const [day, dayItems] of scheduled) {
    const d = new Date(`${day}T00:00:00`);
    const heading = `${WEEKDAYS[d.getDay()]} ${day}`;
    lines.push(markdown ? `## ${heading}` : heading);
    dayItems.forEach(pushItem);
    lines.push('');
  }
  if (unscheduled.length > 0) {
    lines.push(markdown ? '## Open tasks (no date)' : 'Open tasks (no date)');
    unscheduled.forEach(pushItem);
    lines.push('');
  }
  if (scheduled.size === 0 && unscheduled.length === 0) lines.push('(nothing scheduled)');
  return lines.join('\n').trimEnd() + '\n';
}
