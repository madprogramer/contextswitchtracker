/**
 * Schedule = tasks + timeline events + interruptions for a time window,
 * in a shape that can be rendered as iCalendar (feed, range export) or as
 * text/Markdown for pasting into chat/e-mail.
 *
 * Used both server-side (calendar feed) and client-side (Calendar page,
 * Dashboard), so it must stay free of Supabase/browser dependencies.
 */
import { buildCalendar, buildVEvent, escapeText, localDateIn, zonedParts, zonedToUtc, type CalendarOptions } from './ical';

export { localDateIn };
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

/* ---------- durations (#5, option A: derived, no schema) ---------- */

export const DURATION_RULES = {
  /** An event lasts until the next event starts, but never longer than this. */
  maxEventMinutes: 120,
  /** Two events at (almost) the same instant still get a visible block. */
  minEventMinutes: 5,
  /** Interruptions end when resolved, if that is within this cap. */
  maxInterruptionMinutes: 240,
} as const;

const MINUTE = 60 * 1000;

function endOfLocalDayMs(startMs: number, timeZone: string) {
  const p = zonedParts(startMs, timeZone);
  return zonedToUtc(p.y, p.mo, p.d + 1, 0, 0, 0, timeZone);
}

/**
 * Timeline events are point-in-time markers; an event "lasts" until the next
 * event (the original CST model: intervals are derived from consecutive
 * markers). Capped at `maxEventMinutes` and at the end of the local day; the
 * last event of a stretch gets the default block. Interruptions run until
 * `resolved_at` (capped) or get the default block. Tasks are unchanged.
 */
export function deriveEventEnds(items: ScheduleItem[], timeZone: string): ScheduleItem[] {
  const events = items
    .filter((i): i is ScheduleEvent => i.kind === 'event')
    .map((e) => ({ e, start: Date.parse(e.start) }))
    .sort((a, b) => a.start - b.start);
  const ends = new Map<string, string>();
  events.forEach(({ e, start }, idx) => {
    const next = events.slice(idx + 1).find((n) => n.start > start);
    const dayEnd = endOfLocalDayMs(start, timeZone);
    let end = next && next.start - start <= DURATION_RULES.maxEventMinutes * MINUTE
      ? next.start
      : start + EVENT_DEFAULT_MINUTES * MINUTE;
    end = Math.min(end, dayEnd);
    end = Math.max(end, start + DURATION_RULES.minEventMinutes * MINUTE);
    ends.set(e.id, new Date(end).toISOString());
  });
  return items.map((item) => {
    if (item.kind === 'event') return { ...item, end: ends.get(item.id) ?? null };
    if (item.kind === 'interruption') {
      const start = Date.parse(item.start);
      const resolved = item.resolvedAt ? Date.parse(item.resolvedAt) : NaN;
      const ok = Number.isFinite(resolved) && resolved > start && resolved - start <= DURATION_RULES.maxInterruptionMinutes * MINUTE;
      return { ...item, end: new Date(ok ? resolved : start + INTERRUPTION_DEFAULT_MINUTES * MINUTE).toISOString() };
    }
    return item;
  });
}

/** End of an event/interruption: derived if available, else the fixed default block. */
export function eventEnd(item: ScheduleEvent): Date {
  if (item.end) return new Date(item.end);
  const minutes = item.kind === 'interruption' ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES;
  return new Date(Date.parse(item.start) + minutes * MINUTE);
}

/* ---------- privacy ("traffic light") ---------- */

/** full = green (title + notes), partial = yellow (title only), busy = red ("Busy" only). */
export type PrivacyLevel = 'full' | 'partial' | 'busy';

export const PRIVACY_LEVELS: { value: PrivacyLevel; label: string; light: string; description: string }[] = [
  { value: 'full', label: 'Full', light: 'green', description: 'Title and notes' },
  { value: 'partial', label: 'Partial', light: 'yellow', description: 'Title only, no notes' },
  { value: 'busy', label: 'Busy', light: 'red', description: 'Only a "Busy" block' },
];

const RANK: Record<PrivacyLevel, number> = { busy: 0, partial: 1, full: 2 };

export function isPrivacyLevel(v: unknown): v is PrivacyLevel {
  return v === 'full' || v === 'partial' || v === 'busy';
}

/** The least transparent of the given levels; missing levels don't restrict. */
export function leastTransparent(...levels: (PrivacyLevel | null | undefined)[]): PrivacyLevel {
  let out: PrivacyLevel = 'full';
  for (const l of levels) if (l && RANK[l] < RANK[out]) out = l;
  return out;
}

/** Non-cryptographic 2×53-bit hash (cyrb53); only used to make share UIDs unlinkable to internal ids. */
function cyrb53(str: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/**
 * Stable per-link UID: independent of the privacy level (so a calendar app updates
 * the same item when a light changes) but different for every share link.
 */
export function shareUid(salt: string, uid: string): string {
  const key = `${salt}|${uid}`;
  return `cst-share-${cyrb53(key, 1)}${cyrb53(key, 2)}@contextswitchtracker`;
}

export type PrivacyContext = {
  /** Ceiling set by the share link (who you share with). */
  linkLevel: PrivacyLevel;
  /** Day lights keyed by `YYYY-MM-DD` in `timeZone`; missing days are green. */
  dayLevels: Map<string, PrivacyLevel>;
  timeZone: string;
  /** Per-link salt for UIDs (e.g. the share link id). Omit to keep original UIDs. */
  uidSalt?: string;
};

export function dayOf(item: ScheduleItem, timeZone: string): string | null {
  const t = itemTime(item);
  return t ? localDateIn(t, timeZone) : null;
}

export function effectiveLevel(item: ScheduleItem, ctx: PrivacyContext): PrivacyLevel {
  const day = dayOf(item, ctx.timeZone);
  return leastTransparent(
    ctx.linkLevel,
    day ? ctx.dayLevels.get(day) : null,
    item.kind === 'task' ? item.privacy : null,
  );
}

/**
 * Redacts items for a recipient. Nothing is dropped; items are reduced to what
 * their effective level allows. Notes never survive below `full`.
 */
export function applyPrivacy(items: ScheduleItem[], ctx: PrivacyContext): ScheduleItem[] {
  return items.map((item): ScheduleItem => {
    const level = effectiveLevel(item, ctx);
    if (item.kind === 'task') {
      const uid = ctx.uidSalt ? shareUid(ctx.uidSalt, item.uid) : item.uid;
      if (level === 'full') return { ...item, uid, level };
      if (level === 'partial') return { ...item, uid, level, notes: null, sourceEventId: null, attachments: undefined };
      return {
        ...item, uid, level, title: 'Busy', notes: null, sourceEventId: null, priority: null, percentComplete: null, attachments: undefined,
      };
    }
    // The UID must not reveal the item kind (e.g. "interruption") or internal ids.
    const uid = ctx.uidSalt ? shareUid(ctx.uidSalt, `${item.kind}:${item.id}`) : item.uid;
    if (level === 'full') return { ...item, uid, level };
    if (level === 'partial') return { ...item, uid, level, notes: null, attachments: undefined };
    return { ...item, uid, level, title: 'Busy', notes: null, attachments: undefined };
  });
}

/* ---------- items ---------- */

/** Token-gated attachment link exposed to share recipients (only on fully transparent items). */
export type ScheduleAttachment = {
  url: string;
  mimeType: string;
  name?: string | null;
};

export type ScheduleEvent = {
  kind: 'event' | 'interruption';
  id: string;
  title: string;
  notes: string | null;
  start: string;
  updatedAt?: string | null;
  /** Overrides the default `cst-<kind>-<id>@…` UID (set by `applyPrivacy`). */
  uid?: string;
  /** Derived end (see `deriveEventEnds`); falls back to the fixed default block. */
  end?: string | null;
  /** Interruptions only. */
  resolvedAt?: string | null;
  /** Share-link attachment URLs (only present at full transparency). */
  attachments?: ScheduleAttachment[];
  /** Set by `applyPrivacy`. */
  level?: PrivacyLevel;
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
  /** The task's own traffic light. */
  privacy?: PrivacyLevel | null;
  /** Date-only due/start (stored as 23:59 / 00:00 local). Null = unknown (column not migrated yet). */
  dueAllDay?: boolean | null;
  dtstartAllDay?: boolean | null;
  /** Share-link attachment URLs (only present at full transparency). */
  attachments?: ScheduleAttachment[];
  /** Set by `applyPrivacy`. */
  level?: PrivacyLevel;
};

export type ScheduleItem = ScheduleEvent | ScheduleTask;

/* ---------- row mappers (accept loosely-typed Supabase rows) ---------- */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

export const EVENT_COLUMNS = 'id,title,notes,occurred_at,updated_at';
export const INTERRUPTION_COLUMNS = 'id,title,notes,occurred_at,updated_at,resolved_at';
export const TASK_COLUMNS =
  'id,uid,title,notes,dtstart_at,due_at,priority,status,percent_complete,completed_at,sequence,source_event_id,updated_at';
/** Task columns incl. the traffic light (needs migration 20261213160000_calendar_privacy). */
export const TASK_COLUMNS_WITH_PRIVACY = `${TASK_COLUMNS},privacy`;
/**
 * Browser queries read the owner's own rows (RLS) and use `*` so they keep working
 * while a migration adding optional columns (privacy, all-day flags) is not pushed yet.
 * Server routes must list columns explicitly and fail closed instead.
 */
export const CLIENT_TASK_COLUMNS = '*';

export function eventFromRow(row: Row, kind: 'event' | 'interruption' = 'event'): ScheduleEvent {
  return {
    kind,
    id: String(row.id),
    title: str(row.title) ?? '',
    notes: str(row.notes),
    start: str(row.occurred_at) ?? new Date(0).toISOString(),
    updatedAt: str(row.updated_at),
    resolvedAt: kind === 'interruption' ? str(row.resolved_at) : null,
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
    privacy: isPrivacyLevel(row.privacy) ? row.privacy : null,
    dueAllDay: typeof row.due_all_day === 'boolean' ? row.due_all_day : null,
    dtstartAllDay: typeof row.dtstart_all_day === 'boolean' ? row.dtstart_all_day : null,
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
  /** Owner's IANA zone; enables `VALUE=DATE` for date-only tasks. */
  timeZone?: string | null;
};

/** Title as shown to others: busy items carry no label that reveals their kind. */
function displayTitle(item: ScheduleItem) {
  if (item.kind === 'interruption' && item.level !== 'busy') return `[Interruption] ${item.title}`;
  return item.title;
}

/** RFC 5545 CLASS for redacted items (calendar apps hide details of PRIVATE items when re-shared). */
function classFor(level: PrivacyLevel | undefined): string[] {
  if (level === 'busy') return ['CLASS:PRIVATE'];
  if (level === 'partial') return ['CLASS:CONFIDENTIAL'];
  return [];
}

/** RFC 5545 ATTACH URI properties; links are token-gated (no binaries in ICS). */
function attachmentLines(attachments: ScheduleAttachment[] | undefined): string[] {
  if (!attachments || attachments.length === 0) return [];
  const lines: string[] = [];
  for (const attachment of attachments) {
    if (!attachment.url || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(attachment.mimeType)) continue;
    lines.push(`ATTACH;FMTTYPE=${attachment.mimeType}:${attachment.url.replace(/[\r\n]/g, '')}`);
  }
  return lines;
}

export function scheduleToICS(items: ScheduleItem[], opts: ScheduleICSOptions = {}): string {
  const includeNotes = opts.includeNotes ?? true;
  const components = items.map((item) => {
    if (item.kind === 'task') {
      const extra = [...classFor(item.level), ...attachmentLines(item.attachments)];
      if (item.sourceEventId) extra.push(`X-CST-SOURCE-EVENT:${escapeText(item.sourceEventId)}`);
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
        extra: extra.length > 0 ? extra : undefined,
        dueAllDay: item.dueAllDay,
        dtstartAllDay: item.dtstartAllDay,
        timeZone: opts.timeZone,
      });
    }
    const interruption = item.kind === 'interruption';
    const extra = item.level === 'busy' ? [...classFor('busy'), 'TRANSP:OPAQUE'] : [...classFor(item.level)];
    extra.push(...attachmentLines(item.attachments));
    return buildVEvent({
      uid: item.uid ?? `cst-${item.kind}-${item.id}@contextswitchtracker`,
      title: displayTitle(item),
      description: includeNotes ? item.notes : null,
      start: item.start,
      end: item.end ?? null,
      defaultDurationMinutes: interruption ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES,
      dtstamp: item.updatedAt,
      extra,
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
function isStartOfDay(d: Date) {
  return d.getHours() === 0 && d.getMinutes() === 0;
}

function describe(item: ScheduleItem, markdown: boolean): string {
  if (item.kind === 'task') {
    const done = !isOpenTask(item);
    const box = markdown ? (done ? '[x] ' : '[ ] ') : done ? '(done) ' : '';
    const when = (() => {
      if (item.dtstart && !(item.dtstartAllDay ?? isStartOfDay(new Date(item.dtstart)))) return localTime(new Date(item.dtstart));
      if (item.due) {
        const d = new Date(item.due);
        return (item.dueAllDay ?? isEndOfDay(d)) ? 'due' : `due ${localTime(d)}`;
      }
      return item.dtstart ? 'starts' : '';
    })();
    const prio = item.priority && item.priority > 0 ? ` (P${item.priority})` : '';
    return `${box}${when ? `${when} ` : ''}${item.title}${prio}`;
  }
  const start = new Date(item.start);
  const end = eventEnd(item);
  return `${localTime(start)}–${localTime(end)} ${displayTitle(item)}`;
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
