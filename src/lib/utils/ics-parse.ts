/**
 * VEVENT reader for subscribed (external) calendars.
 *
 * - Times: `Z` = UTC; `TZID=` = that zone (IANA names, common Windows names,
 *   and prefixed ids like `/mozilla.org/.../Europe/Berlin`); floating = the
 *   calendar's `X-WR-TIMEZONE` or `defaultTimeZone`. All-day values keep their
 *   calendar date (`date` / `endDate`) so they never shift a day across zones.
 * - Recurrence: RRULE (DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL,
 *   BYDAY incl. ordinals, BYMONTHDAY, BYMONTH, BYSETPOS) expanded in the
 *   event's own zone (DST-correct), minus EXDATE, with RECURRENCE-ID overrides
 *   and cancellations applied. Only instances overlapping the window are returned.
 * - STATUS:CANCELLED events are dropped.
 */
import { isValidTimeZone, zonedParts, zonedToUtc } from './ical';

export type ParsedICSEvent = {
  /** Unique per instance (`<UID>` or `<UID>#<instance start>` for recurrences). */
  uid: string;
  /** The UID from the calendar (shared by all instances of a series). */
  baseUid: string;
  title: string;
  description?: string;
  start: string; // ISO (all-day: UTC midnight of `date`)
  end?: string; // ISO
  allDay: boolean;
  /** All-day only: `YYYY-MM-DD` start date and exclusive end date. */
  date?: string;
  endDate?: string;
  recurring?: boolean;
  sourceName?: string;
};

export type ParseICSOptions = {
  from?: Date;
  to?: Date;
  /** Zone for floating times when the calendar has no X-WR-TIMEZONE. */
  defaultTimeZone?: string;
};

const DAY_MS = 86400000;
const MAX_INSTANCES = 1000;
const MAX_PERIODS = 20000;

/** Common Windows zone names (Outlook/Exchange) -> IANA. */
const WINDOWS_ZONES: Record<string, string> = {
  'UTC': 'UTC',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'GTB Standard Time': 'Europe/Bucharest',
  'Turkey Standard Time': 'Europe/Istanbul',
  'Russian Standard Time': 'Europe/Moscow',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'India Standard Time': 'Asia/Kolkata',
  'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'AUS Eastern Standard Time': 'Australia/Sydney',
};

export function normalizeTimeZone(raw: string | undefined | null, fallback: string): string {
  if (!raw) return fallback;
  const tz = raw.replace(/^"|"$/g, '').trim();
  if (isValidTimeZone(tz)) return tz;
  if (WINDOWS_ZONES[tz]) return WINDOWS_ZONES[tz];
  const m = tz.match(/([A-Za-z]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/);
  if (m && isValidTimeZone(m[1])) return m[1];
  return fallback;
}

/* ---------- low-level parsing ---------- */

function unfold(text: string): string[] {
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) out[out.length - 1] += line.slice(1);
    else if (line.length > 0) out.push(line);
  }
  return out;
}

function unescapeText(text: string) {
  return text.replace(/\\[nN]/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

type Prop = { name: string; params: Record<string, string>; value: string };

/** `NAME;P1=a;P2="b:c":value`, quote-aware. */
function parseProp(line: string): Prop | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) { colon = i; break; }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const parts: string[] = [];
  let cur = '';
  inQuotes = false;
  for (const ch of head) {
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === ';' && !inQuotes) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: parts[0].toUpperCase(), params, value: line.slice(colon + 1) };
}

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };

/** A DATE or DATE-TIME as found in the file. */
type IcsTime =
  | { allDay: true; y: number; mo: number; d: number }
  | { allDay: false; wall: Wall; tz: string; utc: number };

function parseTime(value: string, params: Record<string, string>, floatingTz: string): IcsTime | null {
  const v = value.trim();
  const date = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (date || params.VALUE === 'DATE') {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    return { allDay: true, y: +m[1], mo: +m[2] - 1, d: +m[3] };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!m) {
    const t = Date.parse(v);
    if (!Number.isFinite(t)) return null;
    const p = zonedParts(t, 'UTC');
    return { allDay: false, wall: p, tz: 'UTC', utc: t };
  }
  const wall: Wall = { y: +m[1], mo: +m[2] - 1, d: +m[3], h: +m[4], mi: +m[5], s: m[6] ? +m[6] : 0 };
  const tz = m[7] === 'Z' ? 'UTC' : normalizeTimeZone(params.TZID, floatingTz);
  return { allDay: false, wall, tz, utc: zonedToUtc(wall.y, wall.mo, wall.d, wall.h, wall.mi, wall.s, tz) };
}

/** RFC 5545 DURATION -> ms (calendar days treated as 24 h). */
function parseDuration(v: string): number | null {
  const m = v.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((+(w ?? 0) * 7 + +(d ?? 0)) * 24 * 3600 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
  return sign === '-' ? -ms : ms;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateKey = (y: number, mo: number, d: number) => {
  const t = new Date(Date.UTC(y, mo, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

/* ---------- VEVENT model ---------- */

type RawEvent = {
  uid?: string;
  title?: string;
  description?: string;
  status?: string;
  start?: IcsTime;
  end?: IcsTime;
  durationMs?: number;
  rrule?: string;
  exdates: IcsTime[];
  recurrenceId?: IcsTime;
};

/** Identity of an occurrence: UTC ms for timed, date key for all-day. */
function occurrenceKey(t: IcsTime): string {
  return t.allDay ? `d:${dateKey(t.y, t.mo, t.d)}` : `t:${t.utc}`;
}

type Instance = { start: IcsTime; endMs?: number; endDate?: string };

function instanceFromStart(ev: RawEvent, start: IcsTime): Instance {
  if (start.allDay) {
    const baseStart = ev.start as Extract<IcsTime, { allDay: true }>;
    let days = 1;
    if (ev.end && ev.end.allDay) days = Math.max(1, Math.round((Date.UTC(ev.end.y, ev.end.mo, ev.end.d) - Date.UTC(baseStart.y, baseStart.mo, baseStart.d)) / DAY_MS));
    else if (ev.durationMs) days = Math.max(1, Math.round(ev.durationMs / DAY_MS));
    return { start, endDate: dateKey(start.y, start.mo, start.d + days) };
  }
  const base = ev.start as Extract<IcsTime, { allDay: false }>;
  let duration: number | undefined;
  if (ev.end && !ev.end.allDay) duration = ev.end.utc - base.utc;
  else if (ev.durationMs !== undefined) duration = ev.durationMs;
  return { start, endMs: duration !== undefined ? start.utc + Math.max(0, duration) : undefined };
}

/* ---------- RRULE ---------- */

const WEEKDAY: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count?: number;
  until?: IcsTime;
  byDay: { n: number; dow: number }[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
};

function parseRule(raw: string, floatingTz: string, eventTz: string): Rule | null {
  const map: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) map[k.toUpperCase()] = v;
  }
  const freq = map.FREQ as Rule['freq'];
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const nums = (v?: string) => (v ? v.split(',').map(Number).filter((n) => Number.isFinite(n) && n !== 0) : []);
  return {
    freq,
    interval: Math.max(1, Number(map.INTERVAL) || 1),
    count: map.COUNT ? Math.max(0, Number(map.COUNT)) : undefined,
    until: map.UNTIL ? parseTime(map.UNTIL, {}, eventTz || floatingTz) ?? undefined : undefined,
    byDay: (map.BYDAY ?? '').split(',').filter(Boolean).map((t) => {
      const m = t.match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i);
      return m ? { n: m[1] ? Number(m[1]) : 0, dow: WEEKDAY[m[2].toUpperCase()] } : null;
    }).filter((x): x is { n: number; dow: number } => x !== null),
    byMonthDay: nums(map.BYMONTHDAY),
    byMonth: nums(map.BYMONTH).map((m) => m - 1),
    bySetPos: nums(map.BYSETPOS),
  };
}

const daysIn = (y: number, mo: number) => new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
const dowOf = (y: number, mo: number, d: number) => new Date(Date.UTC(y, mo, d)).getUTCDay();

/** Days of a month selected by BYDAY / BYMONTHDAY (intersection if both). */
function monthDays(y: number, mo: number, rule: Rule, fallbackDay: number): number[] {
  const n = daysIn(y, mo);
  let fromMonthDay: number[] | null = null;
  if (rule.byMonthDay.length > 0) {
    fromMonthDay = rule.byMonthDay.map((k) => (k > 0 ? k : n + k + 1)).filter((k) => k >= 1 && k <= n);
  }
  let fromDay: number[] | null = null;
  if (rule.byDay.length > 0) {
    fromDay = [];
    for (const { n: ord, dow } of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= n; d++) if (dowOf(y, mo, d) === dow) matches.push(d);
      if (ord === 0) fromDay.push(...matches);
      else {
        const pick = ord > 0 ? matches[ord - 1] : matches[matches.length + ord];
        if (pick) fromDay.push(pick);
      }
    }
  }
  if (fromMonthDay && fromDay) return fromMonthDay.filter((d) => fromDay!.includes(d));
  if (fromMonthDay) return fromMonthDay;
  if (fromDay) return fromDay;
  return fallbackDay <= n ? [fallbackDay] : [];
}

/** Candidate dates (y, mo, d) for the i-th period of the rule. */
function periodDates(rule: Rule, i: number, s: { y: number; mo: number; d: number }): [number, number, number][] {
  const step = i * rule.interval;
  let dates: [number, number, number][] = [];
  if (rule.freq === 'DAILY') {
    const t = new Date(Date.UTC(s.y, s.mo, s.d + step));
    dates = [[t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()]];
    if (rule.byDay.length > 0) dates = dates.filter(([y, mo, d]) => rule.byDay.some((b) => b.dow === dowOf(y, mo, d)));
    if (rule.byMonthDay.length > 0) dates = dates.filter(([y, mo, d]) => monthDays(y, mo, { ...rule, byDay: [] }, -1).includes(d));
  } else if (rule.freq === 'WEEKLY') {
    const startDow = dowOf(s.y, s.mo, s.d);
    const mondayOffset = -((startDow + 6) % 7);
    const dows = rule.byDay.length > 0 ? rule.byDay.map((b) => b.dow) : [startDow];
    dates = dows.map((dow) => {
      const t = new Date(Date.UTC(s.y, s.mo, s.d + mondayOffset + step * 7 + ((dow + 6) % 7)));
      return [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()] as [number, number, number];
    });
  } else if (rule.freq === 'MONTHLY') {
    const t = new Date(Date.UTC(s.y, s.mo + step, 1));
    const y = t.getUTCFullYear();
    const mo = t.getUTCMonth();
    dates = monthDays(y, mo, rule, s.d).map((d) => [y, mo, d] as [number, number, number]);
  } else {
    const y = s.y + step;
    const months = rule.byMonth.length > 0 ? rule.byMonth : [s.mo];
    for (const mo of months) {
      const byRule = rule.byDay.length > 0 || rule.byMonthDay.length > 0;
      dates.push(...(byRule ? monthDays(y, mo, rule, s.d) : s.d <= daysIn(y, mo) ? [s.d] : []).map((d) => [y, mo, d] as [number, number, number]));
    }
  }
  if (rule.byMonth.length > 0 && rule.freq !== 'YEARLY') dates = dates.filter(([, mo]) => rule.byMonth.includes(mo));
  dates.sort((a, b) => Date.UTC(a[0], a[1], a[2]) - Date.UTC(b[0], b[1], b[2]));
  if (rule.bySetPos.length > 0) {
    const picked = rule.bySetPos.map((p) => (p > 0 ? dates[p - 1] : dates[dates.length + p])).filter(Boolean);
    dates = picked.sort((a, b) => Date.UTC(a[0], a[1], a[2]) - Date.UTC(b[0], b[1], b[2]));
  }
  return dates;
}

function expand(ev: RawEvent, rule: Rule, windowFrom: number, windowTo: number): IcsTime[] {
  const start = ev.start!;
  const s = start.allDay ? { y: start.y, mo: start.mo, d: start.d } : { y: start.wall.y, mo: start.wall.mo, d: start.wall.d };
  const startNaive = Date.UTC(s.y, s.mo, s.d);
  const untilMs = rule.until
    ? rule.until.allDay
      ? (start.allDay ? Date.UTC(rule.until.y, rule.until.mo, rule.until.d) : zonedToUtc(rule.until.y, rule.until.mo, rule.until.d, 23, 59, 59, start.tz))
      : rule.until.utc
    : Infinity;

  const out: IcsTime[] = [];
  let count = 0;
  const seen = new Set<number>();
  for (let i = 0; i < MAX_PERIODS; i++) {
    const dates = periodDates(rule, i, s);
    if (i === 0 && !dates.some(([y, mo, d]) => Date.UTC(y, mo, d) === startNaive)) dates.unshift([s.y, s.mo, s.d]);
    for (const [y, mo, d] of dates) {
      const naive = Date.UTC(y, mo, d);
      if (naive < startNaive || seen.has(naive)) continue;
      seen.add(naive);
      const inst: IcsTime = start.allDay
        ? { allDay: true, y, mo, d }
        : { allDay: false, wall: { ...start.wall, y, mo, d }, tz: start.tz, utc: zonedToUtc(y, mo, d, start.wall.h, start.wall.mi, start.wall.s, start.tz) };
      const at = inst.allDay ? naive : inst.utc;
      if (at > untilMs) return out;
      count++;
      if (rule.count !== undefined && count > rule.count) return out;
      if (at > windowTo) return out;
      // Occurrences long before the window still count towards COUNT but aren't kept
      // (7-day margin for multi-day events reaching into the window).
      if (at < windowFrom - 7 * DAY_MS) continue;
      out.push(inst);
      if (out.length >= MAX_INSTANCES * 4) return out; // runaway guard (window filtering happens later)
    }
    // Stop early once whole periods are past the window and no COUNT needs tracking.
    if (dates.length > 0) {
      const last = dates[dates.length - 1];
      if (Date.UTC(last[0], last[1], last[2]) - DAY_MS > windowTo) return out;
    }
  }
  return out;
}

/* ---------- public API ---------- */

function toOutput(ev: RawEvent, inst: Instance, sourceName: string | undefined, recurring: boolean): ParsedICSEvent {
  const baseUid = ev.uid || `no-uid-${occurrenceKey(ev.start!)}-${ev.title}`;
  const startIso = inst.start.allDay
    ? new Date(Date.UTC(inst.start.y, inst.start.mo, inst.start.d)).toISOString()
    : new Date(inst.start.utc).toISOString();
  return {
    uid: recurring ? `${baseUid}#${startIso}` : baseUid,
    baseUid,
    title: ev.title ?? '(no title)',
    description: ev.description,
    start: startIso,
    end: inst.start.allDay
      ? (inst.endDate ? new Date(`${inst.endDate}T00:00:00Z`).toISOString() : undefined)
      : inst.endMs !== undefined ? new Date(inst.endMs).toISOString() : undefined,
    allDay: inst.start.allDay,
    date: inst.start.allDay ? dateKey(inst.start.y, inst.start.mo, inst.start.d) : undefined,
    endDate: inst.start.allDay ? inst.endDate : undefined,
    recurring: recurring || undefined,
    sourceName,
  };
}

function overlaps(inst: Instance, from: number, to: number) {
  if (inst.start.allDay) {
    const s = Date.UTC(inst.start.y, inst.start.mo, inst.start.d);
    const e = inst.endDate ? Date.parse(`${inst.endDate}T00:00:00Z`) : s + DAY_MS;
    // All-day dates are zone-less: allow a day of slack on each side.
    return s <= to + DAY_MS && e >= from - DAY_MS;
  }
  const end = inst.endMs ?? inst.start.utc;
  return inst.start.utc <= to && end >= from;
}

export function parseICS(text: string, sourceName?: string, opts: ParseICSOptions = {}): ParsedICSEvent[] {
  const now = Date.now();
  const from = opts.from?.getTime() ?? now - 30 * DAY_MS;
  const to = opts.to?.getTime() ?? now + 365 * DAY_MS;

  const lines = unfold(text);
  let floatingTz = opts.defaultTimeZone && isValidTimeZone(opts.defaultTimeZone) ? opts.defaultTimeZone : 'UTC';
  const xwr = lines.find((l) => l.toUpperCase().startsWith('X-WR-TIMEZONE'));
  if (xwr) floatingTz = normalizeTimeZone(xwr.slice(xwr.indexOf(':') + 1), floatingTz);

  const raws: RawEvent[] = [];
  let cur: RawEvent | null = null;
  let depth = 0; // skip nested components (VALARM) inside VEVENT
  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (upper === 'END:VEVENT') { if (cur) raws.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (upper.startsWith('BEGIN:')) { depth++; continue; }
    if (upper.startsWith('END:')) { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0) continue;
    const prop = parseProp(line);
    if (!prop) continue;
    const { name, params, value } = prop;
    switch (name) {
      case 'UID': cur.uid = value.trim(); break;
      case 'SUMMARY': cur.title = unescapeText(value); break;
      case 'DESCRIPTION': cur.description = unescapeText(value); break;
      case 'STATUS': cur.status = value.trim().toUpperCase(); break;
      case 'DTSTART': cur.start = parseTime(value, params, floatingTz) ?? undefined; break;
      case 'DTEND': cur.end = parseTime(value, params, floatingTz) ?? undefined; break;
      case 'DURATION': cur.durationMs = parseDuration(value) ?? undefined; break;
      case 'RRULE': cur.rrule = value.trim(); break;
      case 'RECURRENCE-ID': cur.recurrenceId = parseTime(value, params, floatingTz) ?? undefined; break;
      case 'EXDATE':
        for (const v of value.split(',')) {
          const t = parseTime(v, params, floatingTz);
          if (t) cur.exdates.push(t);
        }
        break;
      default: break;
    }
  }

  // RECURRENCE-ID overrides, keyed by series UID + original occurrence.
  const overrides = new Map<string, RawEvent>();
  for (const ev of raws) {
    if (ev.uid && ev.recurrenceId) overrides.set(`${ev.uid}|${occurrenceKey(ev.recurrenceId)}`, ev);
  }
  const masterUids = new Set(raws.filter((e) => e.rrule && e.uid && !e.recurrenceId).map((e) => e.uid as string));

  const out: ParsedICSEvent[] = [];
  for (const ev of raws) {
    if (!ev.start) continue;
    const isOverride = !!ev.recurrenceId;
    if (ev.status === 'CANCELLED') continue;
    if (isOverride) {
      // Emitted here only if it belongs to a series we expand (otherwise treat as a single event below).
      if (ev.uid && masterUids.has(ev.uid)) {
        const inst = instanceFromStart(ev, ev.start);
        if (overlaps(inst, from, to)) out.push(toOutput(ev, inst, sourceName, true));
        continue;
      }
    }
    const rule = ev.rrule && !isOverride ? parseRule(ev.rrule, floatingTz, ev.start.allDay ? floatingTz : ev.start.tz) : null;
    if (!rule) {
      const inst = instanceFromStart(ev, ev.start);
      if (overlaps(inst, from, to)) out.push(toOutput(ev, inst, sourceName, false));
      continue;
    }
    const excluded = new Set<string>();
    for (const ex of ev.exdates) {
      excluded.add(occurrenceKey(ex));
      if (ex.allDay) excluded.add(`d:${dateKey(ex.y, ex.mo, ex.d)}`);
    }
    let emitted = 0;
    for (const start of expand(ev, rule, from, to)) {
      const key = occurrenceKey(start);
      const dayKey = start.allDay ? key : `d:${dateKey(start.wall.y, start.wall.mo, start.wall.d)}`;
      if (excluded.has(key) || excluded.has(dayKey)) continue;
      const override = ev.uid ? overrides.get(`${ev.uid}|${key}`) : undefined;
      if (override) continue; // replaced (or cancelled) by its RECURRENCE-ID component
      const inst = instanceFromStart(ev, start);
      if (!overlaps(inst, from, to)) continue;
      out.push(toOutput(ev, inst, sourceName, true));
      if (++emitted >= MAX_INSTANCES) break;
    }
  }

  return out.sort((a, b) => a.start.localeCompare(b.start));
}
