import { toLocalDateString } from '@/lib/utils/date';
import { applyPrivacy, type PrivacyLevel, type ScheduleItem } from '@/lib/utils/schedule';
import { scheduleBounds } from './rangePresets';

export type ExportDay = 'today' | 'tomorrow';

export const EXPORT_DAYS: readonly ExportDay[] = ['today', 'tomorrow'];

/**
 * Owner's one-click day exports (#32): events + tasks starting or due on the
 * selected local day, full detail (notes included). Uses the browser's local
 * time zone until the owner time-zone setting (#25) lands.
 */
const DAY_EXPORT_SOURCES = {
  tasks: true,
  events: true,
  interruptions: false,
  unscheduledTasks: false,
} as const;

export type ExportDaySources = {
  tasks: boolean;
  events: boolean;
  interruptions: boolean;
  unscheduledTasks: boolean;
};

export const TODAY_EXPORT_SOURCES: ExportDaySources = DAY_EXPORT_SOURCES;
export const TOMORROW_EXPORT_SOURCES: ExportDaySources = DAY_EXPORT_SOURCES;

/**
 * Source filter for a day export. Defaults to events + tasks; callers such as
 * Calendar pass their active visibility filters so a tasks-only Calendar view
 * exports tasks only.
 */
export function dayExportSources(overrides?: Partial<ExportDaySources>): ExportDaySources {
  return { ...DAY_EXPORT_SOURCES, ...overrides };
}

/** Human-readable list of the sources included (e.g. "events and tasks", "tasks"). */
export function exportDaySourcesLabel(sources: ExportDaySources): string {
  const parts: string[] = [];
  if (sources.events) parts.push('events');
  if (sources.tasks) parts.push('tasks');
  if (sources.interruptions) parts.push('interruptions');
  if (sources.unscheduledTasks) parts.push('undated tasks');
  if (parts.length === 0) return 'items';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export const EXPORT_DAY_SOURCE_KEYS = ['tasks', 'events', 'interruptions', 'unscheduledTasks'] as const;

/** Compact URL value for source filters (e.g. "tasks" or "events,tasks"); "none" when all off. */
export function exportDaySourcesQuery(sources: ExportDaySources): string {
  const enabled = EXPORT_DAY_SOURCE_KEYS.filter((key) => sources[key]);
  return enabled.length > 0 ? enabled.join(',') : 'none';
}

/** Parse a `sources` query param; undefined when absent or unusable so callers keep defaults. */
export function exportDaySourcesFromQuery(value: string | string[] | null | undefined): ExportDaySources | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  const none = { tasks: false, events: false, interruptions: false, unscheduledTasks: false };
  if (raw === 'none') return dayExportSources(none);
  const result = dayExportSources(none);
  let matched = false;
  for (const token of raw.split(',')) {
    const key = token.trim();
    if ((EXPORT_DAY_SOURCE_KEYS as readonly string[]).includes(key)) {
      result[key as (typeof EXPORT_DAY_SOURCE_KEYS)[number]] = true;
      matched = true;
    }
  }
  return matched ? result : undefined;
}

export const EXPORT_TODAY_GUIDE_HREF = '/guide#export-today';

/** Calendar hub link carrying the active Calendar source filters (for Share / export). */
export function calendarShareHref(sources?: ExportDaySources): string {
  return sources
    ? `/calendar/share?sources=${encodeURIComponent(exportDaySourcesQuery(sources))}`
    : '/calendar/share';
}

/** Share / export page link that preselects the matching Send a schedule range and sources. */
export function exportDayShareHref(kind: ExportDay, sources?: ExportDaySources): string {
  const sourceQuery = sources ? `&sources=${encodeURIComponent(exportDaySourcesQuery(sources))}` : '';
  return `/calendar/share?preset=${kind}${sourceQuery}#export`;
}

export const SHARE_TODAY_HREF = exportDayShareHref('today');
export const SHARE_TOMORROW_HREF = exportDayShareHref('tomorrow');

/** Local-day bounds for today or tomorrow (midnight → 23:59:59.999 of that local date). */
export function exportDayBounds(kind: ExportDay, now: Date = new Date()) {
  return scheduleBounds(kind, undefined, now);
}

/** Local date key (`YYYY-MM-DD`) of the selected export day. */
export function exportDayKey(kind: ExportDay, now: Date = new Date()): string {
  return toLocalDateString(exportDayBounds(kind, now).from);
}

export function exportDayFilename(kind: ExportDay, now: Date = new Date()): string {
  return `cst-${kind}-${exportDayKey(kind, now)}`;
}

export function exportDayTitle(kind: ExportDay, now: Date = new Date()): string {
  return `Schedule ${exportDayKey(kind, now)}`;
}

export function todayExportTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Apply the export traffic light × the selected day's light × each task's
 * light (least transparent wins), same privacy rules as shared exports (#32).
 */
export function exportDayItems(
  items: ScheduleItem[],
  level: PrivacyLevel,
  dayLevels: Map<string, PrivacyLevel>,
  timeZone: string,
  options: { ownerLabel?: string; mergeWindowMinutes?: number } = {},
): ScheduleItem[] {
  return applyPrivacy(items, {
    linkLevel: level,
    dayLevels,
    timeZone,
    ownerLabel: options.ownerLabel,
    mergeWindowMinutes: options.mergeWindowMinutes,
  });
}

export function todayExportBounds(now: Date = new Date()) {
  return exportDayBounds('today', now);
}

export function todayExportDay(now: Date = new Date()): string {
  return exportDayKey('today', now);
}

export function todayExportFilename(now: Date = new Date()): string {
  return exportDayFilename('today', now);
}

export function todayExportTitle(now: Date = new Date()): string {
  return exportDayTitle('today', now);
}

export function todayExportItems(
  items: ScheduleItem[],
  level: PrivacyLevel,
  dayLevels: Map<string, PrivacyLevel>,
  timeZone: string,
  options: { ownerLabel?: string; mergeWindowMinutes?: number } = {},
): ScheduleItem[] {
  return exportDayItems(items, level, dayLevels, timeZone, options);
}

export function tomorrowExportBounds(now: Date = new Date()) {
  return exportDayBounds('tomorrow', now);
}

export function tomorrowExportDay(now: Date = new Date()): string {
  return exportDayKey('tomorrow', now);
}

export function tomorrowExportFilename(now: Date = new Date()): string {
  return exportDayFilename('tomorrow', now);
}

export function tomorrowExportTitle(now: Date = new Date()): string {
  return exportDayTitle('tomorrow', now);
}

export function tomorrowExportItems(
  items: ScheduleItem[],
  level: PrivacyLevel,
  dayLevels: Map<string, PrivacyLevel>,
  timeZone: string,
  options: { ownerLabel?: string; mergeWindowMinutes?: number } = {},
): ScheduleItem[] {
  return exportDayItems(items, level, dayLevels, timeZone, options);
}
