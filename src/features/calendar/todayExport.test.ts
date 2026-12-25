import assert from 'node:assert/strict';
import {
  EXPORT_TODAY_GUIDE_HREF,
  SHARE_TODAY_HREF,
  TODAY_EXPORT_SOURCES,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportTimeZone,
  todayExportTitle,
} from './todayExport';
import { scheduleToICS, scheduleToText, type ScheduleItem } from '@/lib/utils/schedule';

// Local-day bounds: midnight to 23:59:59.999 on the same calendar date.
const noon = new Date(2026, 11, 25, 12, 0, 0);
const { from, to } = todayExportBounds(noon);
assert.equal(todayExportDay(noon), '2026-12-25');
assert.equal(from.getFullYear(), 2026);
assert.equal(from.getMonth(), 11);
assert.equal(from.getDate(), 25);
assert.equal(from.getHours(), 0);
assert.equal(from.getMinutes(), 0);
assert.equal(from.getSeconds(), 0);
assert.equal(from.getMilliseconds(), 0);
assert.equal(to.getFullYear(), 2026);
assert.equal(to.getMonth(), 11);
assert.equal(to.getDate(), 25);
assert.equal(to.getHours(), 23);
assert.equal(to.getMinutes(), 59);
assert.equal(to.getSeconds(), 59);
assert.equal(to.getMilliseconds(), 999);
assert.ok(to.getTime() > from.getTime());

// DST transition days still span exactly one local calendar date.
for (const dstNoon of [new Date(2026, 2, 29, 12), new Date(2026, 9, 25, 12)]) {
  const b = todayExportBounds(dstNoon);
  assert.equal(b.from.getDate(), dstNoon.getDate());
  assert.equal(b.to.getDate(), dstNoon.getDate());
  assert.equal(b.from.getHours(), 0);
  assert.equal(b.to.getHours(), 23);
  assert.ok(b.to.getTime() > b.from.getTime());
}

assert.equal(todayExportFilename(noon), 'cst-today-2026-12-25');
assert.equal(todayExportTitle(noon), 'Schedule 2026-12-25');
assert.equal(TODAY_EXPORT_SOURCES.tasks, true);
assert.equal(TODAY_EXPORT_SOURCES.events, true);
assert.equal(TODAY_EXPORT_SOURCES.interruptions, false);
assert.equal(TODAY_EXPORT_SOURCES.unscheduledTasks, false);
assert.equal(SHARE_TODAY_HREF, '/calendar/share?preset=today#export');
assert.equal(EXPORT_TODAY_GUIDE_HREF, '/guide#export-today');
assert.ok(todayExportTimeZone().length > 0);

// Shared export engine produces both VEVENT and VTODO for today's items.
const sample: ScheduleItem[] = [
  {
    kind: 'event',
    id: 'e1',
    title: 'Morning review',
    notes: 'Check inbox',
    start: from.toISOString(),
    end: new Date(from.getTime() + 30 * 60 * 1000).toISOString(),
  },
  {
    kind: 'task',
    id: 't1',
    uid: 'cst-task-t1@contextswitchtracker',
    title: 'Send report',
    notes: 'Attach numbers',
    dtstart: null,
    due: new Date(from.getTime() + 14 * 60 * 60 * 1000).toISOString(),
    priority: 1,
    status: 'NEEDS-ACTION',
    percentComplete: 0,
    completedAt: null,
    sequence: 0,
  },
];
const ics = scheduleToICS(sample, {
  name: todayExportTitle(noon),
  includeNotes: true,
  timeZone: todayExportTimeZone(),
});
assert.match(ics, /BEGIN:VEVENT/);
assert.match(ics, /BEGIN:VTODO/);
assert.match(ics, /SUMMARY:Morning review/);
assert.match(ics, /SUMMARY:Send report/);
assert.match(ics, /DESCRIPTION:Check inbox/);
assert.match(ics, /DESCRIPTION:Attach numbers/);

const text = scheduleToText(sample, {
  format: 'text',
  title: todayExportTitle(noon),
  includeNotes: true,
});
assert.match(text, /Morning review/);
assert.match(text, /Send report/);
assert.match(text, /Check inbox/);
assert.match(text, /Attach numbers/);
const markdown = scheduleToText(sample, {
  format: 'markdown',
  title: todayExportTitle(noon),
  includeNotes: true,
});
assert.match(markdown, /- \[ \] .*Send report/);

console.log('today export helper tests: all passed');
