/**
 * Shared RFC 5545 primitives used by every iCalendar producer in CST
 * (calendar feed, single-item .ics, range export, VTODO export).
 *
 * Date-times are always written in UTC (`...Z`). Floating local times (no Z,
 * no TZID) are interpreted in the *subscriber's* time zone, which shows wrong
 * times to anyone outside the author's zone and to server-side importers like
 * Google Calendar.
 */

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function formatUTC(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

/** `VALUE=DATE` form (local calendar date of the given instant). */
export function formatDateOnly(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
/** `YYYY-MM-DD` of an instant in an IANA time zone (falls back to UTC for unknown zones). */
export function localDateIn(value: string | Date, timeZone: string): string {
  let fmt = dateFormatters.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
    }
    dateFormatters.set(timeZone, fmt);
  }
  return fmt.format(typeof value === 'string' ? new Date(value) : value);
}

const zoneValidity = new Map<string, boolean>();
export function isValidTimeZone(tz: string | null | undefined): boolean {
  if (!tz) return false;
  let ok = zoneValidity.get(tz);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      ok = true;
    } catch {
      ok = false;
    }
    zoneValidity.set(tz, ok);
  }
  return ok;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
/** Offset (local - UTC, ms) of `tz` at the given instant. */
export function tzOffsetMs(utcMs: number, tz: string): number {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    partsFormatters.set(tz, fmt);
  }
  const parts = fmt.formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Wall-clock time in `tz` -> UTC ms. Month is 0-based; day/month overflow is
 * allowed (e.g. day 32). Non-existent DST times resolve forward, ambiguous ones
 * to the first occurrence.
 */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const guess = Date.UTC(y, mo, d, h, mi, s);
  if (!isValidTimeZone(tz) || tz === 'UTC') return guess;
  const off1 = tzOffsetMs(guess, tz);
  let utc = guess - off1;
  const off2 = tzOffsetMs(utc, tz);
  if (off2 !== off1) utc = guess - off2;
  return utc;
}

/** Wall-clock parts of an instant in `tz` (month 0-based). */
export function zonedParts(utcMs: number, tz: string) {
  const local = new Date(utcMs + (isValidTimeZone(tz) ? tzOffsetMs(utcMs, tz) : 0));
  return {
    y: local.getUTCFullYear(), mo: local.getUTCMonth(), d: local.getUTCDate(),
    h: local.getUTCHours(), mi: local.getUTCMinutes(), s: local.getUTCSeconds(), dow: local.getUTCDay(),
  };
}

/** RFC 5545 TEXT escaping. */
export function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/**
 * Folds a content line at 75 octets (UTF-8), never splitting a multi-byte
 * character. Continuation lines start with a single space.
 */
export function foldLine(line: string): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return [line];
  const out: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > limit) {
      out.push(out.length === 0 ? current : ` ${current}`);
      current = '';
      currentBytes = 0;
      limit = 74; // leading space counts towards the 75 octets
    }
    current += ch;
    currentBytes += bytes;
  }
  if (current.length > 0) out.push(out.length === 0 ? current : ` ${current}`);
  return out;
}

export function foldAll(lines: string[]): string[] {
  return lines.flatMap((line) => foldLine(line));
}

export type VEventInput = {
  uid: string;
  title: string;
  description?: string | null;
  start: string | Date;
  /** Explicit end. All-day: the inclusive last calendar date (DTEND gets +1 day). */
  end?: string | Date | null;
  allDay?: boolean;
  /** Owner's IANA zone for date-only (`allDay`) events; without it runtime-local dates are used. */
  timeZone?: string | null;
  location?: string | null;
  /** Simple recurrence token (`daily`/`weekly`/`monthly`/`yearly`) or a raw RRULE value. */
  recurrence?: string | null;
  url?: string | null;
  categories?: string[];
  /** Stable DTSTAMP (e.g. row updated_at) keeps feed output identical between polls. */
  dtstamp?: string | Date | null;
  defaultDurationMinutes?: number;
  /** Extra already-formatted properties (e.g. `CLASS:PRIVATE`). */
  extra?: string[];
};

function addCalendarDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

function dateOnlyIn(value: Date, timeZone?: string | null): string {
  return timeZone
    ? localDateIn(value, timeZone)
    : `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

const RECURRENCE_RRULE: Record<string, string> = {
  DAILY: 'FREQ=DAILY',
  WEEKLY: 'FREQ=WEEKLY',
  MONTHLY: 'FREQ=MONTHLY',
  YEARLY: 'FREQ=YEARLY',
};

function recurrenceRule(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const upper = value.toUpperCase();
  if (upper.startsWith('RRULE:')) return value.slice(6);
  if (upper.startsWith('FREQ=')) return value;
  return RECURRENCE_RRULE[upper] ?? null;
}

export function buildVEvent(event: VEventInput): string[] {
  const start = new Date(event.start);
  const explicitEnd = event.end ? new Date(event.end) : null;
  const hasEnd = !!explicitEnd && Number.isFinite(explicitEnd.getTime());
  const end = hasEnd
    ? (explicitEnd as Date)
    : new Date(start.getTime() + (event.defaultDurationMinutes ?? 30) * 60 * 1000);
  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeText(event.uid)}`,
    `DTSTAMP:${formatUTC(event.dtstamp ? new Date(event.dtstamp) : new Date())}`,
  ];
  if (event.allDay) {
    const startDate = dateOnlyIn(start, event.timeZone);
    let endDate = startDate;
    if (hasEnd) {
      const candidate = dateOnlyIn(end, event.timeZone);
      if (candidate >= startDate) endDate = candidate;
    }
    const exclusiveEnd = addCalendarDay(endDate);
    lines.push(`DTSTART;VALUE=DATE:${startDate.replace(/-/g, '')}`);
    lines.push(`DTEND;VALUE=DATE:${exclusiveEnd.replace(/-/g, '')}`);
  } else {
    lines.push(`DTSTART:${formatUTC(start)}`);
    lines.push(`DTEND:${formatUTC(end)}`);
  }
  lines.push(`SUMMARY:${escapeText(event.title)}`);
  if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
  if (event.location && event.location.trim()) lines.push(`LOCATION:${escapeText(event.location.trim())}`);
  if (event.recurrence) {
    const rule = recurrenceRule(event.recurrence);
    if (rule) lines.push(`RRULE:${rule}`);
  }
  if (event.url) lines.push(`URL:${escapeText(event.url)}`);
  if (event.categories && event.categories.length > 0) {
    lines.push(`CATEGORIES:${event.categories.map(escapeText).join(',')}`);
  }
  if (event.extra) lines.push(...event.extra);
  lines.push('END:VEVENT');
  return foldAll(lines);
}

export type CalendarOptions = {
  name?: string;
  prodId?: string;
  /** Suggested polling interval for subscribers (RFC 7986 REFRESH-INTERVAL + X-PUBLISHED-TTL). */
  refreshMinutes?: number;
};

export function buildCalendar(components: string[][], opts: CalendarOptions = {}): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${opts.prodId ?? '-//Context Switch Tracker//EN'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  if (opts.name) {
    lines.push(...foldLine(`NAME:${escapeText(opts.name)}`));
    lines.push(...foldLine(`X-WR-CALNAME:${escapeText(opts.name)}`));
  }
  if (opts.refreshMinutes) {
    lines.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${opts.refreshMinutes}M`);
    lines.push(`X-PUBLISHED-TTL:PT${opts.refreshMinutes}M`);
  }
  for (const component of components) lines.push(...component);
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
