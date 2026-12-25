import assert from 'node:assert/strict';
import {
  EXPORT_TODAY_GUIDE_HREF,
  SHARE_TODAY_HREF,
  TODAY_EXPORT_SOURCES,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportItems,
  todayExportTimeZone,
  todayExportTitle,
} from './todayExport';
import { PRIVACY_LEVELS, scheduleToICS, scheduleToText, type ScheduleItem } from '@/lib/utils/schedule';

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


// Traffic lights: export light × today's day light × task light (least transparent wins).
assert.ok(PRIVACY_LEVELS.length === 3);
const day = todayExportDay(noon);
const withTaskLight: ScheduleItem[] = [
  ...sample,
  {
    kind: 'task', id: 't2', uid: 'cst-task-t2@contextswitchtracker', title: 'Private errand', notes: 'Secret note',
    dtstart: null, due: new Date(from.getTime() + 15 * 60 * 60 * 1000).toISOString(),
    priority: null, status: 'NEEDS-ACTION', percentComplete: 0, completedAt: null, sequence: 0, privacy: 'busy',
  },
];

// Default green with all-green day/tasks keeps full detail.
const green = todayExportItems(withTaskLight, 'full', new Map(), todayExportTimeZone());
assert.equal(green[0].title, 'Morning review');
assert.equal(green[0].notes, 'Check inbox');
assert.equal(green[1].notes, 'Attach numbers');
assert.equal(green[2].title, 'Busy');
assert.equal(green[2].notes, null);

// Yellow export light: titles kept, notes gone.
const yellow = todayExportItems(withTaskLight, 'partial', new Map(), todayExportTimeZone());
assert.equal(yellow[0].title, 'Morning review');
assert.equal(yellow[0].notes, null);
assert.equal(yellow[1].title, 'Send report');
assert.equal(yellow[1].notes, null);
const yellowIcs = scheduleToICS(yellow, { name: todayExportTitle(noon), includeNotes: true, timeZone: todayExportTimeZone() });
assert.match(yellowIcs, /CLASS:CONFIDENTIAL/);
assert.doesNotMatch(yellowIcs, /DESCRIPTION:Check inbox/);
const yellowText = scheduleToText(yellow, { format: 'text', title: todayExportTitle(noon), includeNotes: true });
assert.match(yellowText, /Morning review/);
assert.doesNotMatch(yellowText, /Check inbox/);

// Red export light: Busy blocks only, class private + opaque.
const red = todayExportItems(withTaskLight, 'busy', new Map(), todayExportTimeZone());
assert.equal(red[0].title, 'Busy');
assert.equal(red[0].notes, null);
assert.equal(red[1].title, 'Busy');
const redIcs = scheduleToICS(red, { name: todayExportTitle(noon), includeNotes: true, timeZone: todayExportTimeZone() });
assert.match(redIcs, /CLASS:PRIVATE/);
assert.match(redIcs, /TRANSP:OPAQUE/);
assert.doesNotMatch(redIcs, /SUMMARY:Morning review/);

// Green export light still capped by today's yellow day light.
const dayCap = todayExportItems(withTaskLight, 'full', new Map([[day, 'partial']]), todayExportTimeZone());
assert.equal(dayCap[0].title, 'Morning review');
assert.equal(dayCap[0].notes, null);
assert.equal(dayCap[1].notes, null);
assert.equal(dayCap[2].title, 'Busy');

// A different day's light does not affect today's export.
const otherDay = todayExportItems(withTaskLight, 'full', new Map([['2026-12-24', 'busy']]), todayExportTimeZone());
assert.equal(otherDay[0].title, 'Morning review');
assert.equal(otherDay[0].notes, 'Check inbox');
assert.equal(otherDay[2].title, 'Busy');

// Red day light caps everything, including green export and green tasks.
const redDay = todayExportItems(withTaskLight, 'full', new Map([[day, 'busy']]), todayExportTimeZone());
assert.equal(redDay[0].title, 'Busy');
assert.equal(redDay[1].title, 'Busy');

// Local-day bounds and list of sources unchanged by lights.
assert.equal(TODAY_EXPORT_SOURCES.interruptions, false);

console.log('today export helper tests: all passed');

