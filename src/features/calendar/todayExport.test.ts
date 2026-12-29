import assert from 'node:assert/strict';
import {
  EXPORT_DAYS,
  EXPORT_TODAY_GUIDE_HREF,
  SHARE_TODAY_HREF,
  SHARE_TOMORROW_HREF,
  TODAY_EXPORT_SOURCES,
  TOMORROW_EXPORT_SOURCES,
  calendarShareHref,
  dayExportSources,
  exportDaySourcesFromQuery,
  exportDaySourcesLabel,
  exportDaySourcesQuery,
  exportDayKey,
  exportDayShareHref,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportItems,
  todayExportTimeZone,
  todayExportTitle,
  tomorrowExportBounds,
  tomorrowExportDay,
  tomorrowExportFilename,
  tomorrowExportItems,
  tomorrowExportTitle,
} from './todayExport';
import {
  MERGE_WINDOW_MINUTES,
  PRIVACY_LEVELS,
  PRIVACY_TEXT_LIMITS,
  clampMergeWindowMinutes,
  scheduleToICS,
  scheduleToText,
  type ScheduleItem,
  type ScheduleTask,
} from '@/lib/utils/schedule';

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
  const next = tomorrowExportBounds(dstNoon);
  const nextDate = new Date(dstNoon.getFullYear(), dstNoon.getMonth(), dstNoon.getDate() + 1);
  const expectedStart = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate(), 0, 0, 0, 0);
  const expectedEnd = new Date(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate(), 23, 59, 59, 999);
  assert.equal(next.from.getTime(), expectedStart.getTime());
  assert.equal(next.to.getTime(), expectedEnd.getTime());
  assert.equal(next.from.getTime(), b.to.getTime() + 1);
}

// Tomorrow is the next local calendar day: its own midnight → 23:59:59.999 bounds.
const tomorrow = tomorrowExportBounds(noon);
const expectedTomorrowStart = new Date(2026, 11, 26, 0, 0, 0, 0);
const expectedTomorrowEnd = new Date(2026, 11, 26, 23, 59, 59, 999);
assert.equal(tomorrow.from.getTime(), expectedTomorrowStart.getTime());
assert.equal(tomorrow.to.getTime(), expectedTomorrowEnd.getTime());
assert.equal(tomorrow.from.getTime(), to.getTime() + 1);
assert.equal(tomorrowExportDay(noon), '2026-12-26');
assert.equal(exportDayKey('tomorrow', noon), '2026-12-26');
assert.equal(tomorrowExportFilename(noon), 'cst-tomorrow-2026-12-26');
assert.equal(tomorrowExportTitle(noon), 'Schedule 2026-12-26');
assert.deepEqual(EXPORT_DAYS, ['today', 'tomorrow']);

// Month/year rollover: the night before New Year's Day exports Jan 1.
const newYearsEve = new Date(2026, 11, 31, 23, 30, 0);
assert.equal(tomorrowExportDay(newYearsEve), '2027-01-01');
assert.equal(tomorrowExportFilename(newYearsEve), 'cst-tomorrow-2027-01-01');
assert.equal(tomorrowExportTitle(newYearsEve), 'Schedule 2027-01-01');
assert.equal(tomorrowExportBounds(newYearsEve).from.getFullYear(), 2027);
assert.equal(tomorrowExportBounds(newYearsEve).from.getMonth(), 0);
assert.equal(tomorrowExportBounds(newYearsEve).from.getDate(), 1);

assert.equal(todayExportFilename(noon), 'cst-today-2026-12-25');
assert.equal(todayExportTitle(noon), 'Schedule 2026-12-25');
assert.equal(TODAY_EXPORT_SOURCES.tasks, true);
assert.equal(TODAY_EXPORT_SOURCES.events, true);
assert.equal(TODAY_EXPORT_SOURCES.interruptions, false);
assert.equal(TODAY_EXPORT_SOURCES.unscheduledTasks, false);
assert.equal(TOMORROW_EXPORT_SOURCES.tasks, true);
assert.equal(TOMORROW_EXPORT_SOURCES.events, true);
assert.equal(TOMORROW_EXPORT_SOURCES.interruptions, false);
assert.equal(TOMORROW_EXPORT_SOURCES.unscheduledTasks, false);
assert.equal(exportDaySourcesLabel(TODAY_EXPORT_SOURCES), 'events and tasks');

// Source filters follow the page: Calendar's tasks-only view must export tasks only.
assert.deepEqual(dayExportSources(), { tasks: true, events: true, interruptions: false, unscheduledTasks: false });
const tasksOnly = dayExportSources({ tasks: true, events: false, interruptions: false });
assert.deepEqual(tasksOnly, { tasks: true, events: false, interruptions: false, unscheduledTasks: false });
assert.equal(exportDaySourcesLabel(tasksOnly), 'tasks');
assert.equal(exportDaySourcesLabel(dayExportSources({ tasks: false, events: true })), 'events');
assert.equal(
  exportDaySourcesLabel(dayExportSources({ tasks: true, events: true, interruptions: true })),
  'events, tasks and interruptions',
);
assert.equal(
  exportDaySourcesLabel(dayExportSources({ tasks: false, events: false, interruptions: false, unscheduledTasks: true })),
  'undated tasks',
);
assert.equal(exportDaySourcesLabel(dayExportSources({ tasks: false, events: false })), 'items');
// dayExportSources returns a fresh object and never mutates the shared defaults.
const filtered = dayExportSources({ events: false });
assert.notEqual(filtered, TODAY_EXPORT_SOURCES);
assert.equal(TODAY_EXPORT_SOURCES.events, true);
assert.equal(TOMORROW_EXPORT_SOURCES.events, true);
assert.equal(SHARE_TODAY_HREF, '/calendar/share?preset=today#export');
assert.equal(SHARE_TOMORROW_HREF, '/calendar/share?preset=tomorrow#export');
assert.equal(exportDayShareHref('today'), '/calendar/share?preset=today#export');
assert.equal(exportDayShareHref('tomorrow'), '/calendar/share?preset=tomorrow#export');
assert.equal(exportDayShareHref('today', tasksOnly), '/calendar/share?preset=today&sources=tasks#export');
assert.equal(calendarShareHref(tasksOnly), '/calendar/share?sources=tasks');
assert.equal(calendarShareHref(), '/calendar/share');
assert.equal(exportDaySourcesQuery(tasksOnly), 'tasks');
assert.equal(exportDaySourcesQuery(dayExportSources()), 'tasks,events');
assert.equal(exportDaySourcesFromQuery('tasks')?.events, false);
assert.equal(exportDaySourcesFromQuery('tasks')?.tasks, true);
assert.deepEqual(exportDaySourcesFromQuery('tasks'), tasksOnly);
assert.deepEqual(exportDaySourcesFromQuery(['events,tasks,interruptions']), dayExportSources({ interruptions: true }));
assert.equal(exportDaySourcesFromQuery(undefined), undefined);
assert.equal(exportDaySourcesFromQuery('bogus'), undefined);
assert.equal(exportDaySourcesQuery(dayExportSources({ tasks: false, events: false })), 'none');
assert.deepEqual(
  exportDaySourcesFromQuery('none'),
  dayExportSources({ tasks: false, events: false, interruptions: false, unscheduledTasks: false }),
);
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
const tasksOnlyIcs = scheduleToICS([sample[1]], {
  name: todayExportTitle(noon),
  includeNotes: true,
  timeZone: todayExportTimeZone(),
});
assert.match(tasksOnlyIcs, /BEGIN:VTODO/);
// Calendar-only clients (Google/Apple/Outlook) reject VTODO-only exports with
// "No valid events were found", so every scheduled task also gets a VEVENT mirror.
assert.match(tasksOnlyIcs, /BEGIN:VEVENT/);
assert.match(tasksOnlyIcs, /UID:cst-task-t1@contextswitchtracker/);
assert.match(tasksOnlyIcs, /UID:cst-task-t1-event@contextswitchtracker/);
assert.match(tasksOnlyIcs, /SUMMARY:Send report/);
assert.match(tasksOnlyIcs, /DESCRIPTION:Attach numbers/);
assert.equal((tasksOnlyIcs.match(/BEGIN:VEVENT/g) ?? []).length, 1);
assert.equal((tasksOnlyIcs.match(/BEGIN:VTODO/g) ?? []).length, 1);

// Date-only task (due 23:59 owner zone) becomes an all-day VEVENT on its due date.
const allDayTask: ScheduleTask = {
  kind: 'task',
  id: 'all-day-task',
  uid: 'cst-task-all-day-task@contextswitchtracker',
  title: 'Date-only task',
  notes: null,
  dtstart: null,
  due: '2026-12-28T22:59:00.000Z', // 23:59 in Europe/Copenhagen (CET)
  dueAllDay: true,
  priority: null,
  status: 'NEEDS-ACTION',
  percentComplete: null,
  completedAt: null,
  sequence: 0,
};
const allDayIcs = scheduleToICS([allDayTask], { name: 'Date-only', includeNotes: true, timeZone: 'Europe/Copenhagen' });
assert.match(allDayIcs, /BEGIN:VTODO/);
assert.match(allDayIcs, /DUE;VALUE=DATE:20261228/);
assert.match(allDayIcs, /BEGIN:VEVENT/);
assert.match(allDayIcs, /DTSTART;VALUE=DATE:20261228/);
assert.match(allDayIcs, /DTEND;VALUE=DATE:20261229/);
assert.doesNotMatch(allDayIcs, /DTSTART:\d{8}T/);

// Undated open tasks stay VTODO-only: there is no calendar slot to place them.
const undatedTask: ScheduleTask = { ...allDayTask, id: 'undated', uid: 'cst-task-undated@contextswitchtracker', due: null, dueAllDay: false };
const undatedIcs = scheduleToICS([undatedTask], { name: 'Undated', includeNotes: true, timeZone: 'Europe/Copenhagen' });
assert.match(undatedIcs, /BEGIN:VTODO/);
assert.doesNotMatch(undatedIcs, /BEGIN:VEVENT/);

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

// Yellow export light: shortened title + description excerpt, no task metadata.
const yellow = todayExportItems(withTaskLight, 'partial', new Map(), todayExportTimeZone());
assert.equal(yellow[0].title, 'Morning review');
assert.equal(yellow[0].notes, 'Check inbox');
assert.equal(yellow[1].title, 'Send report');
assert.equal(yellow[1].notes, 'Attach numbers');
const yellowIcs = scheduleToICS(yellow, { name: todayExportTitle(noon), includeNotes: true, timeZone: todayExportTimeZone() });
assert.match(yellowIcs, /CLASS:CONFIDENTIAL/);
assert.match(yellowIcs, /DESCRIPTION:Check inbox/);
assert.match(yellowIcs, /DESCRIPTION:Attach numbers/);
const yellowText = scheduleToText(yellow, { format: 'text', title: todayExportTitle(noon), includeNotes: true });
assert.match(yellowText, /Morning review/);
assert.match(yellowText, /Check inbox/);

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
assert.equal(dayCap[0].notes, 'Check inbox');
assert.equal(dayCap[1].notes, 'Attach numbers');
assert.equal(dayCap[2].title, 'Busy');
assert.equal(dayCap[2].notes, null);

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

/* ---------- owner prefix, long-text trimming, close-event merge, task cleanup ---------- */

const tz = todayExportTimeZone();
const owner = 'Ahmet';
const at = (hour: number, minute = 0, dayOffset = 0) =>
  new Date(from.getFullYear(), from.getMonth(), from.getDate() + dayOffset, hour, minute).toISOString();

// Tomorrow's own items use tomorrow's day light and ignore today's day light.
const tomorrowKey = tomorrowExportDay(noon);
assert.equal(tomorrowKey, '2026-12-26');
const tomorrowSample: ScheduleItem[] = [
  { kind: 'event', id: 'te1', title: 'Tomorrow review', notes: 'Check tomorrow', start: at(9, 0, 1), end: at(9, 30, 1) },
  {
    kind: 'task', id: 'tt1', uid: 'cst-task-tt1@contextswitchtracker', title: 'Send tomorrow', notes: 'Attach tomorrow',
    dtstart: null, due: at(14, 0, 1), priority: 1, status: 'NEEDS-ACTION', percentComplete: 0, completedAt: null,
    sequence: 0, privacy: 'busy',
  },
];
const tomorrowCapped = tomorrowExportItems(tomorrowSample, 'full', new Map([[tomorrowKey, 'partial']]), tz);
assert.equal(tomorrowCapped[0].title, 'Tomorrow review');
assert.equal(tomorrowCapped[0].notes, 'Check tomorrow');
assert.equal(tomorrowCapped[1].title, 'Busy');
assert.equal(tomorrowCapped[1].notes, null);
const tomorrowIgnoresTodayLight = tomorrowExportItems(tomorrowSample, 'full', new Map([[day, 'busy']]), tz);
assert.equal(tomorrowIgnoresTodayLight[0].title, 'Tomorrow review');
assert.equal(tomorrowIgnoresTodayLight[0].notes, 'Check tomorrow');
assert.equal(tomorrowIgnoresTodayLight[1].title, 'Busy');
assert.equal(tomorrowIgnoresTodayLight[1].notes, null);

// Merge-window slider is clamped to 15–60 minutes, default 30.
assert.equal(MERGE_WINDOW_MINUTES.min, 15);
assert.equal(MERGE_WINDOW_MINUTES.max, 60);
assert.equal(clampMergeWindowMinutes(5), 15);
assert.equal(clampMergeWindowMinutes(100), 60);
assert.equal(clampMergeWindowMinutes(Number.NaN), 30);
assert.equal(clampMergeWindowMinutes(45), 45);

// Every light level prefixes titles with the owner's display name.
const greenOwned = todayExportItems(withTaskLight, 'full', new Map(), tz, { ownerLabel: owner });
assert.equal(greenOwned[0].title, 'Ahmet: Morning review');
assert.equal(greenOwned[1].title, 'Ahmet: Send report');
assert.equal(greenOwned[2].title, 'Ahmet: Busy');
const tomorrowOwned = tomorrowExportItems(withTaskLight, 'full', new Map(), tz, { ownerLabel: owner });
assert.equal(tomorrowOwned[0].title, 'Ahmet: Morning review');
assert.equal(tomorrowOwned[1].title, 'Ahmet: Send report');
assert.equal(tomorrowOwned[2].title, 'Ahmet: Busy');
const yellowOwned = todayExportItems(withTaskLight, 'partial', new Map(), tz, { ownerLabel: owner });
assert.equal(yellowOwned[0].title, 'Ahmet: Morning review');
assert.equal(yellowOwned[1].title, 'Ahmet: Send report');
const redOwned = todayExportItems(withTaskLight, 'busy', new Map(), tz, { ownerLabel: owner });
assert.equal(redOwned[0].title, 'Ahmet: Busy');
assert.equal(redOwned[1].title, 'Ahmet: Busy');
assert.equal(redOwned[2].title, 'Ahmet: Busy');

// Long descriptions keep their first 25 of 30+ words at green/yellow and end with an ellipsis.
const longDesc = Array.from({ length: 35 }, (_, i) => `word${i + 1}`).join(' ');
const expectedDesc = `${Array.from({ length: 25 }, (_, i) => `word${i + 1}`).join(' ')}…`;
assert.equal(PRIVACY_TEXT_LIMITS.description.thresholdWords, 30);
assert.equal(PRIVACY_TEXT_LIMITS.description.keepWords, 25);
const longTitle = 'one two three four five six seven eight nine ten eleven twelve';
const expectedPartialTitle = 'one two three four five six seven eight…';
assert.equal(PRIVACY_TEXT_LIMITS.title.thresholdWords, 10);
assert.equal(PRIVACY_TEXT_LIMITS.title.keepWords, 8);

const longEvent: ScheduleItem = {
  kind: 'event', id: 'long-event', title: longTitle, notes: longDesc,
  start: at(8), end: new Date(from.getTime() + 8.5 * 60 * 60 * 1000).toISOString(),
};
const longGreen = todayExportItems([longEvent], 'full', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(longGreen.title, `Ahmet: ${longTitle}`);
assert.equal(longGreen.notes, expectedDesc);
assert.ok(longGreen.notes?.endsWith('…'));

const longYellow = todayExportItems([longEvent], 'partial', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(longYellow.title, `Ahmet: ${expectedPartialTitle}`);
assert.equal(longYellow.notes, expectedDesc);

// Short titles/descriptions are not shortened at yellow.
const shortYellow = todayExportItems([sample[0]], 'partial', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(shortYellow.title, 'Ahmet: Morning review');
assert.equal(shortYellow.notes, 'Check inbox');

// Red only shows "Name: Busy", no description or title.
const longRed = todayExportItems([longEvent], 'busy', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(longRed.title, 'Ahmet: Busy');
assert.equal(longRed.notes, null);

// Close same-day events merge at yellow/red according to the configured window.
const closeEvents: ScheduleItem[] = [
  { kind: 'event', id: 'e-a', title: 'Alpha', notes: 'first note', start: at(9), end: at(9, 30) },
  { kind: 'event', id: 'e-b', title: 'Beta', notes: 'second note', start: at(9, 20), end: at(9, 50) },
  { kind: 'event', id: 'e-c', title: 'Gamma', notes: 'third note', start: at(9, 55), end: at(10, 25) },
  { kind: 'event', id: 'e-d', title: 'Delta', notes: 'fourth note', start: at(10, 30), end: at(11) },
];

// Window 15: A→B is 20 min, so nothing merges.
const merged15 = todayExportItems(closeEvents, 'partial', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 15 });
assert.equal(merged15.length, 4);
assert.deepEqual(merged15.map((i) => i.title), [
  'Ahmet: Alpha', 'Ahmet: Beta', 'Ahmet: Gamma', 'Ahmet: Delta',
]);

// Window 30: A+B (20 min) merge; C (gap 35 from B) and D (gap 35 from C) do not.
const merged30 = todayExportItems(closeEvents, 'partial', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 30 });
assert.equal(merged30.length, 3);
assert.equal(merged30[0].title, 'Ahmet: Alpha + Beta');
assert.equal(merged30[0].kind, 'event');
if (merged30[0].kind === 'event') {
  assert.equal(merged30[0].start, at(9));
  assert.equal(merged30[0].end, at(9, 50));
}
assert.equal(merged30[0].notes, 'first note\nsecond note');
assert.equal(merged30[1].title, 'Ahmet: Gamma');
assert.equal(merged30[2].title, 'Ahmet: Delta');

// Window 60: consecutive start gaps 20, 35, 35 chain all four into one block.
const merged60 = todayExportItems(closeEvents, 'partial', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 60 });
assert.equal(merged60.length, 1);
assert.equal(merged60[0].title, 'Ahmet: Alpha + Beta + Gamma + Delta');
assert.equal(merged60[0].notes, 'first note\nsecond note\nthird note\nfourth note');
if (merged60[0].kind === 'event') {
  assert.equal(merged60[0].start, at(9));
  assert.equal(merged60[0].end, at(11));
}

// Red also merges close events, into Busy blocks.
const redMerged = todayExportItems(closeEvents, 'busy', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 30 });
assert.equal(redMerged.length, 3);
assert.deepEqual(redMerged.map((i) => i.title), ['Ahmet: Busy', 'Ahmet: Busy', 'Ahmet: Busy']);
assert.equal(redMerged[0].notes, null);
if (redMerged[0].kind === 'event') {
  assert.equal(redMerged[0].start, at(9));
  assert.equal(redMerged[0].end, at(9, 50));
}
const redMergedIcs = scheduleToICS(redMerged, { name: 'Red merged', includeNotes: true, timeZone: tz });
assert.equal((redMergedIcs.match(/BEGIN:VEVENT/g) ?? []).length, 3);
assert.doesNotMatch(redMergedIcs, /SUMMARY:Alpha/);
assert.match(redMergedIcs, /CLASS:PRIVATE/);

// Green/full never merges; different local days never merge even when close.
const greenNotMerged = todayExportItems(closeEvents, 'full', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 60 });
assert.equal(greenNotMerged.length, 4);
const midnightEvents: ScheduleItem[] = [
  { kind: 'event', id: 'late', title: 'Late', notes: null, start: at(23, 50), end: at(23, 55) },
  { kind: 'event', id: 'early', title: 'Early', notes: null, start: at(0, 5, 1), end: at(0, 10, 1) },
];
const crossDay = todayExportItems(midnightEvents, 'partial', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 60 });
assert.equal(crossDay.length, 2);
assert.deepEqual(crossDay.map((i) => i.title), ['Ahmet: Late', 'Ahmet: Early']);

// Long yellow merged title is shortened after joining, then prefixed.
const longMerged = todayExportItems([
  { kind: 'event', id: 'lm1', title: 'alpha beta gamma delta epsilon', notes: null, start: at(14), end: at(14, 10) },
  { kind: 'event', id: 'lm2', title: 'zeta eta theta iota kappa', notes: null, start: at(14, 15), end: at(14, 25) },
], 'partial', new Map(), tz, { ownerLabel: owner, mergeWindowMinutes: 30 });
assert.equal(longMerged.length, 1);
assert.equal(longMerged[0].title, 'Ahmet: alpha beta gamma delta epsilon + zeta eta…');

// Yellow/red tasks lose completion, priority, progress, sequence, source links and attachments.
const richTask: ScheduleTask = {
  kind: 'task',
  id: 'rich-task',
  uid: 'cst-task-rich-task@contextswitchtracker',
  title: 'Finish report',
  notes: 'Short task note',
  dtstart: at(11),
  due: at(12),
  priority: 1,
  status: 'COMPLETED',
  percentComplete: 100,
  completedAt: at(12, 30),
  closedAt: at(12, 30),
  outcomeNote: 'Learning: start earlier next time',
  createdAt: at(8),
  archivedAt: at(13),
  listId: 'list-work',
  sequence: 4,
  sourceEventId: 'event-123',
  attachments: [{ url: 'https://example.test/private-proof', mimeType: 'image/jpeg', name: 'proof.jpg' }],
  privacy: null,
  updatedAt: at(7),
};
const partialTask = todayExportItems([richTask], 'partial', new Map(), tz, { ownerLabel: owner })[0] as ScheduleTask;
assert.equal(partialTask.title, 'Ahmet: Finish report');
assert.equal(partialTask.notes, 'Short task note');
assert.equal(partialTask.priority, null);
assert.equal(partialTask.status, 'NEEDS-ACTION');
assert.equal(partialTask.percentComplete, null);
assert.equal(partialTask.completedAt, null);
assert.equal(partialTask.closedAt, null);
assert.equal(partialTask.outcomeNote, null);
assert.equal(partialTask.createdAt, null);
assert.equal(partialTask.archivedAt, null);
assert.equal(partialTask.listId, null);
assert.equal(partialTask.sequence, null);
assert.equal(partialTask.sourceEventId, null);
assert.equal(partialTask.attachments, undefined);
const partialTaskIcs = scheduleToICS([partialTask], { name: 'Partial task', includeNotes: true, timeZone: tz });
assert.match(partialTaskIcs, /CLASS:CONFIDENTIAL/);
assert.match(partialTaskIcs, /STATUS:NEEDS-ACTION/);
assert.doesNotMatch(partialTaskIcs, /STATUS:COMPLETED/);
assert.doesNotMatch(partialTaskIcs, /PRIORITY:/);
assert.doesNotMatch(partialTaskIcs, /PERCENT-COMPLETE:/);
assert.doesNotMatch(partialTaskIcs, /COMPLETED:/);
assert.doesNotMatch(partialTaskIcs, /X-CST-SOURCE-EVENT/);
assert.doesNotMatch(partialTaskIcs, /ATTACH/);

const redTask = todayExportItems([richTask], 'busy', new Map(), tz, { ownerLabel: owner })[0] as ScheduleTask;
assert.equal(redTask.title, 'Ahmet: Busy');
assert.equal(redTask.notes, null);
assert.equal(redTask.priority, null);
assert.equal(redTask.status, 'NEEDS-ACTION');
assert.equal(redTask.percentComplete, null);
assert.equal(redTask.completedAt, null);
assert.equal(redTask.closedAt, null);
assert.equal(redTask.outcomeNote, null);
assert.equal(redTask.createdAt, null);
assert.equal(redTask.archivedAt, null);
assert.equal(redTask.listId, null);
assert.equal(redTask.sequence, null);
assert.equal(redTask.sourceEventId, null);
assert.equal(redTask.attachments, undefined);
const redTaskIcs = scheduleToICS([redTask], { name: 'Red task', includeNotes: true, timeZone: tz });
assert.match(redTaskIcs, /SUMMARY:Ahmet: Busy/);
assert.match(redTaskIcs, /CLASS:PRIVATE/);
assert.doesNotMatch(redTaskIcs, /DESCRIPTION:/);
assert.doesNotMatch(redTaskIcs, /PRIORITY:|PERCENT-COMPLETE:|COMPLETED:/);

// Green keeps task metadata.
const fullTask = todayExportItems([richTask], 'full', new Map(), tz, { ownerLabel: owner })[0] as ScheduleTask;
assert.equal(fullTask.title, 'Ahmet: Finish report');
assert.equal(fullTask.priority, 1);
assert.equal(fullTask.status, 'COMPLETED');
assert.equal(fullTask.percentComplete, 100);
assert.equal(fullTask.completedAt, at(12, 30));
assert.equal(fullTask.closedAt, at(12, 30));
assert.equal(fullTask.outcomeNote, 'Learning: start earlier next time');
assert.equal(fullTask.createdAt, at(8));
assert.equal(fullTask.archivedAt, at(13));
assert.equal(fullTask.listId, 'list-work');
assert.equal(fullTask.sequence, 4);
assert.equal(fullTask.sourceEventId, 'event-123');
assert.equal(fullTask.attachments?.length, 1);

// Interruptions: owner prefix first, marker only at full, never at yellow/red.
const interruption: ScheduleItem = {
  kind: 'interruption', id: 'int-1', title: 'Phone call', notes: 'Urgent',
  start: at(13), resolvedAt: at(13, 15),
};
const fullInt = todayExportItems([interruption], 'full', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(fullInt.title, 'Ahmet: [Interruption] Phone call');
const fullIntIcs = scheduleToICS([fullInt], { name: 'Full int', includeNotes: true, timeZone: tz });
assert.match(fullIntIcs, /SUMMARY:Ahmet: \[Interruption\] Phone call/);
const partialInt = todayExportItems([interruption], 'partial', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(partialInt.title, 'Ahmet: Phone call');
const partialIntIcs = scheduleToICS([partialInt], { name: 'Partial int', includeNotes: true, timeZone: tz });
assert.doesNotMatch(partialIntIcs, /SUMMARY:.*\[Interruption\]/);
assert.match(partialIntIcs, /SUMMARY:Ahmet: Phone call/);
const busyInt = todayExportItems([interruption], 'busy', new Map(), tz, { ownerLabel: owner })[0];
assert.equal(busyInt.title, 'Ahmet: Busy');
const busyIntIcs = scheduleToICS([busyInt], { name: 'Busy int', includeNotes: true, timeZone: tz });
assert.match(busyIntIcs, /SUMMARY:Ahmet: Busy/);
assert.doesNotMatch(busyIntIcs, /\[Interruption\]/);
// Unredacted items (personal feed) still show the interruption marker.
assert.match(scheduleToICS([interruption], { name: 'Feed', includeNotes: true, timeZone: tz }), /SUMMARY:\[Interruption\] Phone call/);

console.log('today export helper tests: all passed');

