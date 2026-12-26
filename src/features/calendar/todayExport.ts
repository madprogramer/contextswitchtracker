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

export const TODAY_EXPORT_SOURCES = DAY_EXPORT_SOURCES;
export const TOMORROW_EXPORT_SOURCES = DAY_EXPORT_SOURCES;

export const EXPORT_TODAY_GUIDE_HREF = '/guide#export-today';

/** Share / export page link that preselects the matching Send a schedule range. */
export function exportDayShareHref(kind: ExportDay): string {
  return `/calendar/share?preset=${kind}#export`;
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
