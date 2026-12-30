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
import type { TaskIcsRelation } from './taskDependencies';

/** Events/interruptions are point-in-time; until they get real durations (#5) they are exported as fixed blocks. */
export const EVENT_DEFAULT_MINUTES = 30;
export const INTERRUPTION_DEFAULT_MINUTES = 15;

/* ---------- event categories & simple recurrence ---------- */

export const EVENT_KINDS = ['log', 'appointment', 'key_date'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  log: 'Timeline log',
  appointment: 'Appointment',
  key_date: 'Key date',
};

export const EVENT_RECURRENCES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type EventRecurrence = (typeof EVENT_RECURRENCES)[number];
export const EVENT_RECURRENCE_LABELS: Record<EventRecurrence, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

export function isEventKind(value: unknown): value is EventKind {
  return typeof value === 'string' && (EVENT_KINDS as readonly string[]).includes(value);
}

export function isEventRecurrence(value: unknown): value is EventRecurrence {
  return typeof value === 'string' && (EVENT_RECURRENCES as readonly string[]).includes(value);
}

export function eventKindOf(item: ScheduleEvent): EventKind {
  return item.eventKind ?? 'log';
}

/* ---------- recurrence helpers (simple calendar entries) ---------- */

const DAY_MS = 24 * 60 * 60 * 1000;

type LocalParts = { y: number; mo: number; d: number; h: number; mi: number; s: number };

function localSerial(p: Pick<LocalParts, 'y' | 'mo' | 'd'>): number {
  return Math.floor(Date.UTC(p.y, p.mo, p.d) / DAY_MS);
}

function partsFromSerial(serial: number, base: Pick<LocalParts, 'h' | 'mi' | 's'>): LocalParts {
  const d = new Date(serial * DAY_MS);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: base.h, mi: base.mi, s: base.s };
}

function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
}

function addMonthsToParts(base: LocalParts, months: number): LocalParts {
  const total = base.y * 12 + base.mo + months;
  const y = Math.floor(total / 12);
  const mo = ((total % 12) + 12) % 12;
  const d = Math.min(base.d, daysInMonth(y, mo));
  return { y, mo, d, h: base.h, mi: base.mi, s: base.s };
}

function occurrenceParts(base: LocalParts, recurrence: EventRecurrence, index: number): LocalParts {
  switch (recurrence) {
    case 'daily':
      return partsFromSerial(localSerial(base) + index, base);
    case 'weekly':
      return partsFromSerial(localSerial(base) + index * 7, base);
    case 'monthly':
      return addMonthsToParts(base, index);
    case 'yearly':
      return addMonthsToParts(base, index * 12);
  }
}

/** Rough occurrence index to start iterating near a range (keeps long-running series cheap). */
function lowerOccurrenceIndex(base: LocalParts, recurrence: EventRecurrence, fromParts: LocalParts): number {
  const dayDiff = localSerial(fromParts) - localSerial(base);
  const monthDiff = (fromParts.y - base.y) * 12 + (fromParts.mo - base.mo);
  let estimate = 0;
  switch (recurrence) {
    case 'daily': estimate = dayDiff; break;
    case 'weekly': estimate = Math.floor(dayDiff / 7); break;
    case 'monthly': estimate = monthDiff; break;
    case 'yearly': estimate = Math.floor(monthDiff / 12); break;
  }
  return Math.max(0, estimate - 3);
}

/** True when a recurring entry has an occurrence on the given local calendar date (`YYYY-MM-DD`). */
export function recurrenceAppliesOnLocalDate(item: ScheduleEvent, date: string, timeZone: string): boolean {
  if (!item.recurrence) return false;
  const startDate = localDateIn(item.start, timeZone);
  if (date < startDate) return false;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ty, tm, td] = date.split('-').map(Number);
  const dayDiff = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(sy, sm - 1, sd)) / DAY_MS);
  if (dayDiff < 0) return false;
  switch (item.recurrence) {
    case 'daily':
      return true;
    case 'weekly':
      return dayDiff % 7 === 0;
    case 'monthly': {
      const monthDiff = (ty - sy) * 12 + (tm - 1 - (sm - 1));
      return monthDiff >= 0 && td === Math.min(sd, daysInMonth(ty, tm - 1));
    }
    case 'yearly':
      return ty >= sy && tm === sm && td === Math.min(sd, daysInMonth(ty, sm - 1));
  }
}

/**
 * Expands recurring calendar entries into concrete occurrences overlapping
 * [from, to] in `timeZone`. Used client-side by the Calendar, day exports and
 * text exports; the server feed instead emits the RRULE master. Occurrences
 * have `recurrence: null` and stable ids/UIDs (`<id>~<start>`), so exported
 * single occurrences don't compound into duplicates.
 */
export function expandRecurringEvents(
  items: ScheduleItem[],
  from: Date | string,
  to: Date | string,
  timeZone: string,
): ScheduleItem[] {
  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  const out: ScheduleItem[] = [];
  const DEFAULT_DURATION_MS = 30 * 60 * 1000;
  for (const item of items) {
    if (item.kind !== 'event' || !item.recurrence) {
      out.push(item);
      continue;
    }
    const masterStartMs = Date.parse(item.start);
    if (!Number.isFinite(masterStartMs)) continue;
    const masterEndMs = item.end ? Date.parse(item.end) : NaN;
    const hasExplicitEnd = Number.isFinite(masterEndMs);
    const startLocal = zonedParts(masterStartMs, timeZone);
    const base: LocalParts = { y: startLocal.y, mo: startLocal.mo, d: startLocal.d, h: startLocal.h, mi: startLocal.mi, s: startLocal.s };
    const endLocal = hasExplicitEnd ? zonedParts(masterEndMs, timeZone) : null;
    const allDayEndOffset = item.allDay && endLocal ? localSerial(endLocal) - localSerial(base) : 0;
    const fromParts = zonedParts(fromMs, timeZone);
    let index = lowerOccurrenceIndex(base, item.recurrence, fromParts);
    const maxIterations = 10000;
    for (let i = 0; i < maxIterations; i++, index++) {
      const p = occurrenceParts(base, item.recurrence, index);
      const occStartMs = item.allDay
        ? zonedToUtc(p.y, p.mo, p.d, 0, 0, 0, timeZone)
        : zonedToUtc(p.y, p.mo, p.d, p.h, p.mi, p.s, timeZone);
      if (occStartMs > toMs) break;
      let occEndMs: number | null = null;
      if (item.allDay) {
        if (hasExplicitEnd) {
          const endP = partsFromSerial(localSerial(p) + Math.max(0, allDayEndOffset), { h: 23, mi: 59, s: 0 });
          occEndMs = zonedToUtc(endP.y, endP.mo, endP.d, 23, 59, 0, timeZone);
        }
      } else if (hasExplicitEnd) {
        occEndMs = occStartMs + (masterEndMs - masterStartMs);
      }
      const overlapEnd = occEndMs ?? (item.allDay
        ? zonedToUtc(p.y, p.mo, p.d + 1, 0, 0, 0, timeZone)
        : occStartMs + DEFAULT_DURATION_MS);
      if (overlapEnd < fromMs || occStartMs > toMs) continue;
      if (occStartMs < fromMs && overlapEnd <= fromMs) continue;
      const occKey = item.allDay
        ? `${p.y}${String(p.mo + 1).padStart(2, '0')}${String(p.d).padStart(2, '0')}`
        : new Date(occStartMs).toISOString().replace(/[-:.]/g, '');
      out.push({
        ...item,
        id: occStartMs === masterStartMs ? item.id : `${item.id}~${occKey}`,
        start: new Date(occStartMs).toISOString(),
        end: occEndMs != null ? new Date(occEndMs).toISOString() : item.allDay ? null : item.end ?? null,
        recurrence: null,
        seriesId: item.id,
        seriesStart: item.start,
        seriesEnd: item.end ?? null,
        seriesRecurrence: item.recurrence,
        uid: undefined,
      });
    }
  }
  return out;
}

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
  const ends = new Map<string, string | null>();
  events.forEach(({ e, start }, idx) => {
    // Explicit stored ends (appointments, multi-day/all-day entries) are kept as-is.
    if (e.end) {
      if (Number.isFinite(Date.parse(e.end))) {
        ends.set(e.id, e.end);
        return;
      }
    }
    // An all-day entry without an end is a single all-day block; it needs no derived clock end.
    if (e.allDay) {
      ends.set(e.id, null);
      return;
    }
    const next = events.slice(idx + 1).find((n) => n.start > start && !n.e.allDay);
    const dayEnd = endOfLocalDayMs(start, timeZone);
    let end = next && next.start - start <= DURATION_RULES.maxEventMinutes * MINUTE
      ? next.start
      : start + EVENT_DEFAULT_MINUTES * MINUTE;
    end = Math.min(end, dayEnd);
    end = Math.max(end, start + DURATION_RULES.minEventMinutes * MINUTE);
    ends.set(e.id, new Date(end).toISOString());
  });
  return items.map((item) => {
    if (item.kind === 'event') {
      const end = ends.get(item.id);
      return { ...item, end: end === undefined ? item.end ?? null : end };
    }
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
  if (item.kind === 'event' && item.allDay) {
    const start = new Date(item.start);
    return new Date(start.getTime() + 24 * 60 * MINUTE);
  }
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
  let level = leastTransparent(
    ctx.linkLevel,
    day ? ctx.dayLevels.get(day) : null,
    item.kind === 'task' ? item.privacy : item.kind === 'event' ? item.privacy : null,
  );
  // A recurring master represents occurrences on later days too. Fail closed: if any
  // occurrence in the loaded day-light window falls on a less transparent day, cap it.
  if (item.kind === 'event' && item.recurrence && ctx.dayLevels.size > 0) {
    for (const [date, dayLevel] of ctx.dayLevels.entries()) {
      if (date === day) continue;
      if (dayLevel !== 'full' && recurrenceAppliesOnLocalDate(item, date, ctx.timeZone)) {
        level = leastTransparent(level, dayLevel);
      }
    }
  }
  // Multi-day entries span later days; a less transparent day in the span caps the entry.
  if (item.kind === 'event' && item.end && ctx.dayLevels.size > 0) {
    const startDay = day;
    const endDay = localDateIn(item.end, ctx.timeZone);
    if (startDay && endDay && endDay > startDay) {
      for (const [date, dayLevel] of ctx.dayLevels.entries()) {
        if (date > startDay && date <= endDay && dayLevel !== 'full') {
          level = leastTransparent(level, dayLevel);
        }
      }
    }
  }
  return level;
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
      const related = item.related && item.related.length > 0
        ? item.related.map((relation) => ({
            ...relation,
            uid: ctx.uidSalt ? shareUid(ctx.uidSalt, relation.uid) : relation.uid,
          }))
        : undefined;
      return { ...item, uid, level, title: titleFor(item.title), notes, related };
    }
    // Yellow/red tasks expose only title (shortened at yellow), description excerpt and timing;
    // completion outcome/priority/progress/source-event/attachments/dependencies are stripped.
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
      closedAt: null,
      outcomeNote: null,
      createdAt: null,
      archivedAt: null,
      listId: null,
      sequence: null,
      attachments: undefined,
      related: undefined,
    };
  }

  const fullEventTitle = item.kind === 'interruption' ? `[Interruption] ${item.title}` : item.title;

  // The UID must not reveal the item kind (e.g. "interruption") or internal ids.
  const uid = ctx.uidSalt ? shareUid(ctx.uidSalt, `${item.kind}:${item.id}`) : item.uid;
  if (level === 'full') return { ...item, uid, level, title: titleFor(fullEventTitle), notes };
  if (level === 'partial') {
    // Calendar-entry category, location and recurrence are contextual details: hide
    // them at yellow/red so appointment/key-date clues don't leak in shares/exports.
    return {
      ...item,
      uid,
      level,
      title: titleFor(item.title),
      notes,
      location: null,
      recurrence: null,
      seriesRecurrence: null,
      sourceTaskId: null,
      eventKind: item.kind === 'event' ? undefined : item.eventKind,
      attachments: undefined,
    };
  }
  return {
    ...item,
    uid,
    level,
    title: titleFor(item.title),
    notes: null,
    location: null,
    recurrence: null,
    seriesRecurrence: null,
    sourceTaskId: null,
    eventKind: item.kind === 'event' ? undefined : item.eventKind,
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
  /** Explicit stored end (appointments / multi-day); derived end for legacy events. */
  end?: string | null;
  /** Calendar entry category; legacy/omitted rows are timeline logs. */
  eventKind?: EventKind;
  /** Set on expanded recurring occurrences: the master row id and original start/end. */
  seriesId?: string;
  seriesStart?: string;
  seriesEnd?: string | null;
  seriesRecurrence?: EventRecurrence | null;
  /** All-day (date-only) entry. Multi-day is `all_day` + an inclusive `ends_at`. */
  allDay?: boolean;
  location?: string | null;
  recurrence?: EventRecurrence | null;
  /** The entry's own traffic light (calendar entries). */
  privacy?: PrivacyLevel | null;
  /** Interruptions only. */
  resolvedAt?: string | null;
  /** Provenance: task this event was converted from (tasks → event). */
  sourceTaskId?: string | null;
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
  /** Provenance: event/calendar entry this task was created from (event → task). */
  sourceEventId?: string | null;
  createdAt?: string | null;
  /** Explicit durable close moment (success or failure); unrelated to later edits. */
  closedAt?: string | null;
  /** Optional closure/learning note (task-outcome metadata, never a Timeline entry by itself). */
  outcomeNote?: string | null;
  /** Set when converted to a calendar event and hidden from active lists/calendars. */
  archivedAt?: string | null;
  listId?: string | null;
  updatedAt?: string | null;
  /** The task's own traffic light. */
  privacy?: PrivacyLevel | null;
  /** Date-only due/start (stored as 23:59 / 00:00 local). Null = unknown (column not migrated yet). */
  dueAllDay?: boolean | null;
  dtstartAllDay?: boolean | null;
  /** Share-link attachment URLs (only present at full transparency). */
  attachments?: ScheduleAttachment[];
  /** RFC 9253 RELATED-TO dependency projection, stripped on redacted items. */
  related?: TaskIcsRelation[];
  /** Set by `applyPrivacy`. */
  level?: PrivacyLevel;
};

export type ScheduleItem = ScheduleEvent | ScheduleTask;

/* ---------- row mappers (accept loosely-typed Supabase rows) ---------- */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

export const EVENT_COLUMNS =
  'id,title,notes,occurred_at,updated_at,kind,ends_at,all_day,location,recurrence,privacy,source_task_id';
export const INTERRUPTION_COLUMNS = 'id,title,notes,occurred_at,updated_at,resolved_at';
export const TASK_COLUMNS =
  'id,uid,title,notes,dtstart_at,due_at,priority,status,percent_complete,completed_at,sequence,source_event_id,created_at,closed_at,outcome_note,archived_at,list_id,updated_at';
/** Task columns incl. the traffic light (needs migration 20261213160000_calendar_privacy). */
export const TASK_COLUMNS_WITH_PRIVACY = `${TASK_COLUMNS},privacy`;
/**
 * Browser queries read the owner's own rows (RLS) and use `*` so they keep working
 * while a migration adding optional columns (privacy, all-day flags) is not pushed yet.
 * Server routes must list columns explicitly and fail closed instead.
 */
export const CLIENT_TASK_COLUMNS = '*';

export function eventFromRow(row: Row, kind: 'event' | 'interruption' = 'event'): ScheduleEvent {
  const base: ScheduleEvent = {
    kind,
    id: String(row.id),
    title: str(row.title) ?? '',
    notes: str(row.notes),
    start: str(row.occurred_at) ?? new Date(0).toISOString(),
    updatedAt: str(row.updated_at),
    resolvedAt: kind === 'interruption' ? str(row.resolved_at) : null,
  };
  if (kind !== 'event') return base;
  return {
    ...base,
    eventKind: isEventKind(row.kind) ? row.kind : 'log',
    end: str(row.ends_at),
    allDay: row.all_day === true,
    location: str(row.location),
    recurrence: isEventRecurrence(row.recurrence) ? row.recurrence : null,
    privacy: isPrivacyLevel(row.privacy) ? row.privacy : null,
    sourceTaskId: str(row.source_task_id),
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
    createdAt: str(row.created_at),
    closedAt: str(row.closed_at),
    outcomeNote: str(row.outcome_note),
    archivedAt: str(row.archived_at),
    listId: str(row.list_id),
    updatedAt: str(row.updated_at),
    privacy: isPrivacyLevel(row.privacy) ? row.privacy : null,
    dueAllDay: typeof row.due_all_day === 'boolean' ? row.due_all_day : null,
    dtstartAllDay: typeof row.dtstart_all_day === 'boolean' ? row.dtstart_all_day : null,
  };
}

export function isArchivedTask(t: ScheduleTask): boolean {
  return typeof t.archivedAt === 'string' && t.archivedAt.length > 0;
}

/**
 * Calendar/schedule projection: linked task ↔ event pairs coalesce to one
 * logical item, and archived tasks (converted to events) are hidden.
 * - Archived task → event is primary; the task is dropped (its outcome/milestones
 *   are attached by the Calendar projection separately).
 * - Active task linked from an event → task is primary; the duplicate event is dropped.
 * Storage is untouched: both rows and their provenance remain available.
 */
export function logicalScheduleItems(items: ScheduleItem[]): ScheduleItem[] {
  const eventsById = new Map<string, ScheduleEvent>();
  const eventsBySeriesId = new Map<string, ScheduleEvent[]>();
  const eventsBySourceTaskId = new Map<string, ScheduleEvent[]>();
  for (const item of items) {
    if (item.kind !== 'event') continue;
    eventsById.set(item.id, item);
    if (item.seriesId) {
      const list = eventsBySeriesId.get(item.seriesId);
      if (list) list.push(item);
      else eventsBySeriesId.set(item.seriesId, [item]);
    }
    if (item.sourceTaskId) {
      const list = eventsBySourceTaskId.get(item.sourceTaskId);
      if (list) list.push(item);
      else eventsBySourceTaskId.set(item.sourceTaskId, [item]);
    }
  }
  const archivedTaskIds = new Set<string>();
  const droppedEventIds = new Set<string>();
  const droppedSeriesIds = new Set<string>();

  for (const item of items) {
    if (item.kind !== 'task') continue;
    if (isArchivedTask(item)) {
      archivedTaskIds.add(item.id);
      continue;
    }
    // Active task is primary: hide every matching event occurrence (including
    // recurring occurrences keyed by their master `seriesId`).
    const matches = new Set<ScheduleEvent>();
    if (item.sourceEventId) {
      const byId = eventsById.get(item.sourceEventId);
      if (byId) matches.add(byId);
      for (const e of eventsBySeriesId.get(item.sourceEventId) ?? []) matches.add(e);
    }
    for (const e of eventsBySourceTaskId.get(item.id) ?? []) matches.add(e);
    for (const e of matches) {
      droppedEventIds.add(e.id);
      if (e.seriesId) droppedSeriesIds.add(e.seriesId);
    }
  }

  return items.filter((item) => {
    if (item.kind === 'task' && archivedTaskIds.has(item.id)) return false;
    if (item.kind === 'event') {
      if (droppedEventIds.has(item.id)) return false;
      if (item.seriesId && droppedSeriesIds.has(item.seriesId)) return false;
    }
    return true;
  });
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
  // Dependencies are emitted only between fully visible task components; a
  // redacted/missing target must not leak a relationship or UID.
  const metadataTaskUids = new Set<string>();
  for (const item of items) {
    if (item.kind === 'task' && (item.level === undefined || item.level === 'full')) {
      metadataTaskUids.add(item.uid);
    }
  }
  const components: string[][] = [];
  for (const item of items) {
    if (item.kind === 'task') {
      const extra = [...classFor(item.level), ...attachmentLines(item.attachments)];
      if (item.sourceEventId) extra.push(`X-CST-SOURCE-EVENT:${escapeText(item.sourceEventId)}`);
      const related = metadataTaskUids.has(item.uid)
        ? item.related?.filter((relation) => metadataTaskUids.has(relation.uid))
        : undefined;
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
        related: related && related.length > 0 ? related : undefined,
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
      allDay: item.kind === 'event' && !!item.allDay,
      timeZone: opts.timeZone,
      location: item.kind === 'event' ? item.location ?? null : null,
      recurrence: item.kind === 'event' ? item.recurrence ?? null : null,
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
  const location = item.kind === 'event' && item.location ? ` @ ${item.location}` : '';
  const repeat = item.kind === 'event' && item.recurrence ? ` ↻ ${item.recurrence}` : '';
  if (item.kind === 'event' && item.allDay) {
    const startDay = localDate(start);
    if (item.end) {
      const endDay = localDate(new Date(item.end));
      if (endDay > startDay) return `all day until ${endDay} ${displayTitle(item)}${location}${repeat}`;
    }
    return `all day ${displayTitle(item)}${location}${repeat}`;
  }
  return `${localTime(start)}–${localTime(end)} ${displayTitle(item)}${location}${repeat}`;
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
