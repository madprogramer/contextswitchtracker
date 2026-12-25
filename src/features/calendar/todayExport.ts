import { toLocalDateString } from '@/lib/utils/date';
import { applyPrivacy, type PrivacyLevel, type ScheduleItem } from '@/lib/utils/schedule';
import { scheduleBounds } from './rangePresets';

/**
 * Owner's one-click "today" export (#32): events + tasks starting or due
 * today, full detail (notes included). Uses the browser's local time zone
 * until the owner time-zone setting (#25) lands.
 */
export const TODAY_EXPORT_SOURCES = {
  tasks: true,
  events: true,
  interruptions: false,
  unscheduledTasks: false,
} as const;

export const SHARE_TODAY_HREF = '/calendar/share?preset=today#export';
export const EXPORT_TODAY_GUIDE_HREF = '/guide#export-today';

export function todayExportBounds(now: Date = new Date()) {
  return scheduleBounds('today', undefined, now);
}

export function todayExportDay(now: Date = new Date()): string {
  return toLocalDateString(now);
}

export function todayExportFilename(now: Date = new Date()): string {
  return `cst-today-${todayExportDay(now)}`;
}

export function todayExportTitle(now: Date = new Date()): string {
  return `Schedule ${todayExportDay(now)}`;
}

export function todayExportTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Apply the export traffic light × today's day light × each task's light
 * (least transparent wins), same privacy rules as shared exports (#32).
 */
export function todayExportItems(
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
