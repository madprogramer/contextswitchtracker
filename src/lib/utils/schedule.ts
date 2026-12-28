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

/**
 * full = green (prefixed title + notes, long descriptions shortened),
 * partial = yellow (prefixed shortened title + description excerpt; task
 * metadata neutralized), busy = red (prefixed "Busy" only).
 */
export type PrivacyLevel = 'full' | 'partial' | 'busy';

export const PRIVACY_LEVELS: { value: PrivacyLevel; label: string; light: string; description: string }[] = [
  { value: 'full', label: 'Full', light: 'green', description: 'Title and notes (very long notes shortened)' },
  { value: 'partial', label: 'Partial', light: 'yellow', description: 'Shortened title and description excerpt' },
  { value: 'busy', label: 'Busy', light: 'red', description: 'Only a "Busy" block' },
];

/** Yellow/red merge window for close events (minutes). Also stored per user. */
export const MERGE_WINDOW_MINUTES = { min: 15, max: 60, default: 30 } as const;

/** Text limits: titles over the threshold keep fewer words; descriptions likewise (with ellipsis). */
export const PRIVACY_TEXT_LIMITS = {
  title: { thresholdWords: 10, keepWords: 8 },
  description: { thresholdWords: 30, keepWords: 25 },
} as const;

export function clampMergeWindowMinutes(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return MERGE_WINDOW_MINUTES.default;
  return Math.min(MERGE_WINDOW_MINUTES.max, Math.max(MERGE_WINDOW_MINUTES.min, Math.round(n)));
}

/** Collapse longer text to its first `keepWords` words + ellipsis; shorter text is unchanged. */
export function shortenLongText(text: string | null | undefined, thresholdWords: number, keepWords: number): string | null {
  if (text == null) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const words = trimmed.split(/\s+/);
  if (words.length <= thresholdWords) return text;
  return `${words.slice(0, keepWords).join(' ')}…`;
}

function withOwnerPrefix(title: string, ownerLabel?: string): string {
  const name = ownerLabel?.trim();
  return name ? `${name}: ${title}` : title;
}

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
  /** Owner's display name; prefixes exported titles as "Name: ...". */
  ownerLabel?: string;
  /** Same-day events (yellow/red) merge when consecutive starts are ≤ this many minutes apart (15–60). */
  mergeWindowMinutes?: number;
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

function redactItem(item: ScheduleItem, level: PrivacyLevel, ctx: PrivacyContext): ScheduleItem {
  const notes = level === 'busy'
    ? null
    : shortenLongText(item.notes, PRIVACY_TEXT_LIMITS.description.thresholdWords, PRIVACY_TEXT_LIMITS.description.keepWords);
  const titleFor = (title: string) => withOwnerPrefix(
    level === 'busy'
      ? 'Busy'
      : level === 'partial'
        ? shortenLongText(title, PRIVACY_TEXT_LIMITS.title.thresholdWords, PRIVACY_TEXT_LIMITS.title.keepWords) ?? title
        : title,
    ctx.ownerLabel,
  );

  if (item.kind === 'task') {
    const uid = ctx.uidSalt ? shareUid(ctx.uidSalt, item.uid) : item.uid;
    if (level === 'full') {
      return { ...item, uid, level, title: titleFor(item.title), notes };
    }
    // Yellow/red tasks expose only title (shortened at yellow), description excerpt and timing;
    // completion outcome/priority/progress/source-event/attachments are stripped.
    return {
      ...item,
      uid,
      level,
      title: titleFor(item.title),
      notes,
      sourceEventId: null,
      priority: null,
      status: 'NEEDS-ACTION',
      percentComplete: null,
      completedAt: null,
      sequence: null,
      attachments: undefined,
    };
  }

  const fullEventTitle = item.kind === 'interruption' ? `[Interruption] ${item.title}` : item.title;

  // The UID must not reveal the item kind (e.g. "interruption") or internal ids.
  const uid = ctx.uidSalt ? shareUid(ctx.uidSalt, `${item.kind}:${item.id}`) : item.uid;
  if (level === 'full') return { ...item, uid, level, title: titleFor(fullEventTitle), notes };
  if (level === 'partial') {
    return { ...item, uid, level, title: titleFor(item.title), notes, attachments: undefined };
  }
  return {
    ...item,
    uid,
    level,
    title: titleFor(item.title),
    notes: null,
    resolvedAt: null,
    attachments: undefined,
  };
}

/**
 * Redacts items for a recipient. Nothing is dropped; items are reduced to what
 * their effective level allows:
 * - full: real title + (long-shortened) notes; task metadata kept.
 * - partial: owner-prefixed shortened title + description excerpt; task
 *   metadata neutralized (not done, no priority/progress/completed/sequence).
 * - busy: owner-prefixed "Busy" block only.
 * Every level prefixes the owner name. Yellow/red same-day events whose
 * consecutive starts are within `mergeWindowMinutes` are merged into one block
 * (title joined for yellow, "Busy" for red) so close meetings don't reveal
 * their count/timing.
 */
export function applyPrivacy(items: ScheduleItem[], ctx: PrivacyContext): ScheduleItem[] {
  const levels = items.map((item) => effectiveLevel(item, ctx));
  const windowMs = clampMergeWindowMinutes(ctx.mergeWindowMinutes ?? MERGE_WINDOW_MINUTES.default) * MINUTE;

  type Entry = { index: number; item: ScheduleEvent; level: PrivacyLevel; startMs: number; endMs: number };
  const mergeGroups = new Map<string, Entry[]>();
  items.forEach((item, index) => {
    if (item.kind !== 'event') return;
    const level = levels[index];
    if (level === 'full') return;
    const startMs = Date.parse(item.start);
    if (!Number.isFinite(startMs)) return;
    const endMs = item.end ? Date.parse(item.end) : eventEnd(item).getTime();
    const key = `${level}|${dayOf(item, ctx.timeZone) ?? ''}`;
    const entry: Entry = { index, item, level, startMs, endMs: Number.isFinite(endMs) ? endMs : startMs };
    const list = mergeGroups.get(key);
    if (list) list.push(entry);
    else mergeGroups.set(key, [entry]);
  });

  const replacements = new Map<number, ScheduleItem>();
  const skipped = new Set<number>();
  for (const entries of mergeGroups.values()) {
    if (entries.length < 2) continue;
    const sorted = [...entries].sort((a, b) => a.startMs - b.startMs || a.item.id.localeCompare(b.item.id));
    let cluster: Entry[] = [];
    let clusterStart = 0;
    let clusterEnd = 0;
    let previousStart = 0;
    const flush = () => {
      if (cluster.length > 1) {
        const leader = Math.min(...cluster.map((e) => e.index));
        const ids = cluster.map((e) => e.item.id).sort();
        const level = cluster[0].level;
        const titles = [...new Set(cluster.map((e) => e.item.title))];
        const notes = [...new Set(cluster.map((e) => e.item.notes).filter((n): n is string => !!n))];
        const updatedAt = cluster.map((e) => e.item.updatedAt).filter((u): u is string => !!u).sort().pop() ?? null;
        const synthetic: ScheduleEvent = {
          kind: 'event',
          id: `merged-${ids.join('+')}`,
          title: level === 'partial' ? titles.join(' + ') : 'Busy',
          notes: level === 'partial' && notes.length > 0 ? notes.join('\n') : null,
          start: new Date(clusterStart).toISOString(),
          end: new Date(clusterEnd).toISOString(),
          updatedAt,
        };
        replacements.set(leader, redactItem(synthetic, level, ctx));
        for (const e of cluster) if (e.index !== leader) skipped.add(e.index);
      }
      cluster = [];
    };
    for (const entry of sorted) {
      if (cluster.length === 0) {
        cluster = [entry];
        clusterStart = entry.startMs;
        clusterEnd = entry.endMs;
        previousStart = entry.startMs;
      } else if (entry.startMs - previousStart <= windowMs) {
        // Events are point-in-time markers (their derived end can reach the next
        // event), so "close together" is measured between consecutive starts.
        cluster.push(entry);
        clusterEnd = Math.max(clusterEnd, entry.endMs);
        previousStart = entry.startMs;
      } else {
        flush();
        cluster = [entry];
        clusterStart = entry.startMs;
        clusterEnd = entry.endMs;
        previousStart = entry.startMs;
      }
    }
    flush();
  }

  const out: ScheduleItem[] = [];
  items.forEach((item, index) => {
    const replacement = replacements.get(index);
    if (replacement) {
      out.push(replacement);
      return;
    }
    if (skipped.has(index)) return;
    out.push(redactItem(item, levels[index], ctx));
  });
  return out;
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

/** Title as shown to others: busy/partial items carry no label that reveals their kind. */
function displayTitle(item: ScheduleItem) {
  // `applyPrivacy` bakes the interruption marker (after the owner prefix) into
  // fully transparent items; unredacted items still get the marker here.
  if (item.kind === 'interruption' && item.level == null) {
    return `[Interruption] ${item.title}`;
  }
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

/** A separate UID per component type: the VTODO and its calendar VEVENT mirror are distinct components. */
export function taskEventUid(taskUid: string): string {
  const at = taskUid.lastIndexOf('@');
  return at === -1 ? `${taskUid}-event` : `${taskUid.slice(0, at)}-event${taskUid.slice(at)}`;
}

/**
 * Calendar-app-compatible VEVENT mirror of a scheduled task. Google/Apple/Outlook
 * Calendar ignore VTODO and reject a file with no VEVENT; emitting both keeps task
 * apps (Reminders/Nextcloud Tasks/Thunderbird) working and lets calendar apps import
 * tasks too. Undated tasks have no calendar placement and stay VTODO-only.
 */
function taskCalendarEvent(task: ScheduleTask, opts: ScheduleICSOptions): ReturnType<typeof buildVEvent> | null {
  const useStart = !!task.dtstart;
  const rawStart = task.dtstart ?? task.due;
  if (!rawStart) return null;
  const start = new Date(rawStart);
  if (Number.isNaN(start.getTime())) return null;
  const zone = opts.timeZone || null;
  const timeZone = zone || 'UTC';
  const local = zonedParts(start.getTime(), timeZone);
  const conventionalAllDay = useStart ? local.h === 0 && local.mi === 0 : local.h === 23 && local.mi === 59;
  const explicitAllDay = useStart ? task.dtstartAllDay : task.dueAllDay;
  // VALUE=DATE needs the owner's zone; without one, keep the UTC date-time.
  const allDay = !!zone && (explicitAllDay ?? conventionalAllDay);

  let end: string | null = null;
  if (!allDay && useStart && task.due) {
    const due = new Date(task.due);
    const dueMs = due.getTime();
    if (Number.isFinite(dueMs) && dueMs > start.getTime() && localDateIn(due, timeZone) === localDateIn(start, timeZone)) {
      end = due.toISOString();
    }
  }

  const extra = [...classFor(task.level)];
  if (task.level === 'busy') extra.push('TRANSP:OPAQUE');
  extra.push(...attachmentLines(task.attachments));
  if (task.sourceEventId) extra.push(`X-CST-SOURCE-EVENT:${escapeText(task.sourceEventId)}`);

  return buildVEvent({
    uid: taskEventUid(task.uid),
    title: task.title,
    description: opts.includeNotes === false ? null : task.notes,
    start: start.toISOString(),
    end,
    allDay,
    timeZone: zone,
    defaultDurationMinutes: EVENT_DEFAULT_MINUTES,
    dtstamp: task.updatedAt,
    extra: extra.length > 0 ? extra : undefined,
  });
}

export function scheduleToICS(items: ScheduleItem[], opts: ScheduleICSOptions = {}): string {
  const includeNotes = opts.includeNotes ?? true;
  const components: string[][] = [];
  for (const item of items) {
    if (item.kind === 'task') {
      const extra = [...classFor(item.level), ...attachmentLines(item.attachments)];
      if (item.sourceEventId) extra.push(`X-CST-SOURCE-EVENT:${escapeText(item.sourceEventId)}`);
      components.push(buildVTodo({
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
      }));
      const calendarEvent = taskCalendarEvent(item, opts);
      if (calendarEvent) components.push(calendarEvent);
      continue;
    }
    const interruption = item.kind === 'interruption';
    const extra = item.level === 'busy' ? [...classFor('busy'), 'TRANSP:OPAQUE'] : [...classFor(item.level)];
    extra.push(...attachmentLines(item.attachments));
    components.push(buildVEvent({
      uid: item.uid ?? `cst-${item.kind}-${item.id}@contextswitchtracker`,
      title: displayTitle(item),
      description: includeNotes ? item.notes : null,
      start: item.start,
      end: item.end ?? null,
      defaultDurationMinutes: interruption ? INTERRUPTION_DEFAULT_MINUTES : EVENT_DEFAULT_MINUTES,
      dtstamp: item.updatedAt,
      extra,
    }));
  }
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
