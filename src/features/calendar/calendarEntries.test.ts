import assert from 'node:assert/strict';
import {
  applyPrivacy,
  deriveEventEnds,
  expandRecurringEvents,
  scheduleToICS,
  scheduleToText,
  type ScheduleEvent,
} from '@/lib/utils/schedule';
import { eventToTaskDraft, taskToEventDraft } from '@/lib/utils/calendarConversion';
import { toCalItems } from './calendarItems';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const localIso = (y: number, m: number, d: number, h = 0, min = 0, sec = 0) =>
  new Date(y, m - 1, d, h, min, sec).toISOString();

// ---- All-day, multi-day, location and recurrence in ICS ----
const allDayEvent: ScheduleEvent = {
  kind: 'event',
  id: 'conf-1',
  title: 'Team offsite',
  notes: 'Bring laptop',
  start: localIso(2026, 12, 30, 0, 0), // local 2026-12-30 00:00
  end: localIso(2027, 1, 2, 23, 59), // local 2027-01-02 23:59 (inclusive)
  allDay: true,
  eventKind: 'appointment',
  location: 'Berlin, DE',
  recurrence: 'weekly',
  privacy: 'full',
  updatedAt: '2026-12-20T10:00:00.000Z',
};
const allDayIcs = scheduleToICS([allDayEvent], { name: 'Entries', includeNotes: true, timeZone: tz });
assert.match(allDayIcs, /DTSTART;VALUE=DATE:20261230/);
assert.match(allDayIcs, /DTEND;VALUE=DATE:20270103/); // inclusive end date + 1 day
assert.match(allDayIcs, /LOCATION:Berlin\\, DE/);
assert.match(allDayIcs, /RRULE:FREQ=WEEKLY/);
assert.match(allDayIcs, /DESCRIPTION:Bring laptop/);

// Single-day all-day event still gets an exclusive next-day DTEND.
const singleAllDay: ScheduleEvent = {
  kind: 'event', id: 'kd-1', title: 'Renew passport', notes: null,
  start: localIso(2026, 12, 30, 0, 0), end: null, allDay: true, eventKind: 'key_date', privacy: 'full',
};
const singleIcs = scheduleToICS([singleAllDay], { includeNotes: true, timeZone: tz });
assert.match(singleIcs, /DTSTART;VALUE=DATE:20261230/);
assert.match(singleIcs, /DTEND;VALUE=DATE:20261231/);
assert.doesNotMatch(singleIcs, /RRULE/);

// Timed appointment keeps explicit end and location; text export includes both.
const appointment: ScheduleEvent = {
  kind: 'event', id: 'ap-1', title: 'Dentist', notes: 'Bring card',
  start: '2026-12-30T08:00:00.000Z', end: '2026-12-30T08:45:00.000Z',
  allDay: false, eventKind: 'appointment', location: 'Smile Clinic', recurrence: null, privacy: 'full',
};
const apptIcs = scheduleToICS([appointment], { includeNotes: true, timeZone: tz });
assert.match(apptIcs, /DTSTART:20261230T080000Z/);
assert.match(apptIcs, /DTEND:20261230T084500Z/);
assert.match(apptIcs, /LOCATION:Smile Clinic/);
const apptText = scheduleToText([appointment], { format: 'text' });
assert.match(apptText, /Dentist @ Smile Clinic/);
const allDayText = scheduleToText([allDayEvent], { format: 'text' });
assert.match(allDayText, /all day until 2027-01-02 Team offsite @ Berlin, DE ↻ weekly/);

// deriveEventEnds preserves explicit ends and does not invent one for all-day entries.
const derived = deriveEventEnds([appointment, singleAllDay], tz);
assert.equal((derived[0] as ScheduleEvent).end, appointment.end);
assert.equal((derived[1] as ScheduleEvent).end, null);

// ---- Privacy: event light and contextual details ----
const owner = 'Ahmet';
const full = applyPrivacy([{ ...allDayEvent, notes: 'Secret venue details' }], {
  linkLevel: 'full', dayLevels: new Map(), timeZone: tz, ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(full.title, 'Ahmet: Team offsite');
assert.equal(full.location, 'Berlin, DE');
assert.equal(full.recurrence, 'weekly');
assert.equal(full.eventKind, 'appointment');

const partial = applyPrivacy([allDayEvent], {
  linkLevel: 'partial', dayLevels: new Map(), timeZone: tz, ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(partial.level, 'partial');
assert.equal(partial.location, null);
assert.equal(partial.recurrence, null);
assert.equal(partial.eventKind, undefined);
assert.equal(partial.notes, 'Bring laptop'); // short excerpt kept at yellow
const partialIcs = scheduleToICS([partial], { includeNotes: true, timeZone: tz });
assert.doesNotMatch(partialIcs, /LOCATION:/);
assert.doesNotMatch(partialIcs, /RRULE:/);
assert.match(partialIcs, /CLASS:CONFIDENTIAL/);

const busy = applyPrivacy([allDayEvent], {
  linkLevel: 'busy', dayLevels: new Map(), timeZone: tz, ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(busy.title, 'Ahmet: Busy');
assert.equal(busy.notes, null);
assert.equal(busy.location, null);
assert.equal(busy.recurrence, null);
assert.equal(busy.eventKind, undefined);
const busyIcs = scheduleToICS([busy], { includeNotes: true, timeZone: tz });
assert.doesNotMatch(busyIcs, /LOCATION:|RRULE:|DESCRIPTION:/);
assert.match(busyIcs, /CLASS:PRIVATE/);

// Event's own light caps a green link; redaction strips context just like a partial day.
const ownLight = applyPrivacy([{ ...appointment, privacy: 'partial' }], {
  linkLevel: 'full', dayLevels: new Map(), timeZone: tz, ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(ownLight.level, 'partial');
assert.equal(ownLight.location, null);

// Multi-day day lights: a red day inside the span caps the whole entry.
const redNewYear = applyPrivacy([{ ...allDayEvent, recurrence: null }], {
  linkLevel: 'full',
  dayLevels: new Map([['2027-01-01', 'busy']]),
  timeZone: tz,
  ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(redNewYear.level, 'busy');
assert.equal(redNewYear.title, 'Ahmet: Busy');

// Recurring master checks day lights on later occurrence days.
const weeklyMaster: ScheduleEvent = {
  ...appointment,
  id: 'weekly-1',
  title: 'Standup',
  end: '2026-12-30T08:15:00.000Z',
  location: null,
  recurrence: 'weekly',
  start: '2026-12-30T08:00:00.000Z',
};
const recurrenceDay = applyPrivacy([weeklyMaster], {
  linkLevel: 'full',
  dayLevels: new Map([['2027-01-06', 'partial']]),
  timeZone: tz,
  ownerLabel: owner,
})[0] as ScheduleEvent;
assert.equal(recurrenceDay.level, 'partial');

// ---- Recurrence expansion ----
const rangeItems = expandRecurringEvents(
  [{ ...weeklyMaster, privacy: 'full' }],
  '2026-12-30T00:00:00.000Z',
  '2027-01-14T23:59:59.000Z',
  'UTC',
);
assert.equal(rangeItems.length, 3);
assert.deepEqual(
  rangeItems.map((i) => (i as ScheduleEvent).start),
  ['2026-12-30T08:00:00.000Z', '2027-01-06T08:00:00.000Z', '2027-01-13T08:00:00.000Z'],
);
assert.equal((rangeItems[0] as ScheduleEvent).id, 'weekly-1');
assert.equal((rangeItems[1] as ScheduleEvent).seriesId, 'weekly-1');
assert.equal((rangeItems[1] as ScheduleEvent).seriesStart, weeklyMaster.start);
assert.equal((rangeItems[1] as ScheduleEvent).seriesRecurrence, 'weekly');
assert.equal(rangeItems.every((i) => i.kind === 'event' && (i as ScheduleEvent).recurrence === null), true);

// Recurring all-day event spanning 2 extra days; each occurrence keeps the span.
const recurringAllDay: ScheduleEvent = {
  ...allDayEvent,
  id: 'span-1',
  start: '2026-12-30T00:00:00.000Z',
  end: '2027-01-01T23:59:00.000Z',
  recurrence: 'monthly',
};
const monthlySpans = expandRecurringEvents([recurringAllDay], '2027-01-01T00:00:00.000Z', '2027-04-01T00:00:00.000Z', 'UTC') as ScheduleEvent[];
// The Dec 30 occurrence overlaps Jan 1-2 via its end date, so it is included too.
assert.deepEqual(monthlySpans.map((i) => i.start), [
  '2026-12-30T00:00:00.000Z', '2027-01-30T00:00:00.000Z', '2027-02-28T00:00:00.000Z', '2027-03-30T00:00:00.000Z',
]);
assert.equal(monthlySpans[1].end, '2027-02-01T23:59:00.000Z');

// Month-end clamping: Jan 31 monthly repeats on Feb 28 then Mar 31.
const monthEnd: ScheduleEvent = {
  ...appointment,
  id: 'month-end',
  start: '2027-01-31T09:00:00.000Z',
  end: null,
  allDay: false,
  recurrence: 'monthly',
};
const clamped = expandRecurringEvents([monthEnd], '2027-02-01T00:00:00.000Z', '2027-04-01T00:00:00.000Z', 'UTC') as ScheduleEvent[];
assert.deepEqual(clamped.map((i) => i.start), ['2027-02-28T09:00:00.000Z', '2027-03-31T09:00:00.000Z']);

// Long-running daily series starting before the range stays cheap and accurate.
const oldDaily: ScheduleEvent = {
  ...appointment, id: 'old-daily', start: '2020-01-01T07:00:00.000Z', end: null, recurrence: 'daily',
};
const dailyOccurrences = expandRecurringEvents([oldDaily], '2026-12-29T00:00:00.000Z', '2026-12-31T23:59:59.000Z', 'UTC') as ScheduleEvent[];
assert.deepEqual(dailyOccurrences.map((i) => i.start), [
  '2026-12-29T07:00:00.000Z', '2026-12-30T07:00:00.000Z', '2026-12-31T07:00:00.000Z',
]);

// ---- Calendar rendering: multi-day all-day spans across covered days ----
const calItems = toCalItems(
  [{ ...allDayEvent, recurrence: null }],
  [],
);
assert.deepEqual(calItems.map((i) => i.day), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
assert.equal(calItems.every((i) => i.allDay && i.eventKind === 'appointment'), true);
const singleDayItems = toCalItems([singleAllDay], []);
assert.equal(singleDayItems.length, 1);
assert.equal(singleDayItems[0].day, '2026-12-30');
assert.equal(singleDayItems[0].eventKind, 'key_date');

// ---- Task ↔ event conversion builders ----
const timedTask = {
  title: 'Prepare demo', notes: 'Show slides',
  dtstart_at: '2026-12-30T09:00:00.000Z', dtstart_all_day: false,
  due_at: '2026-12-30T10:30:00.000Z', due_all_day: false, privacy: 'partial',
};
const taskEvent = taskToEventDraft(timedTask);
assert.equal(taskEvent.kind, 'appointment');
assert.equal(taskEvent.privacy, 'partial');
assert.equal(taskEvent.occurred_at, timedTask.dtstart_at);
assert.equal(taskEvent.ends_at, timedTask.due_at);
assert.equal(taskEvent.all_day, false);
assert.equal(taskEvent.location, null);
assert.equal(taskEvent.recurrence, null);

const dateOnlyTask = {
  title: 'Renew insurance', notes: null,
  due_at: '2026-12-31T22:59:00.000Z', due_all_day: true, privacy: 'busy',
};
const keyDate = taskToEventDraft(dateOnlyTask, { kind: 'key_date' });
assert.equal(keyDate.kind, 'key_date');
assert.equal(keyDate.all_day, true);
assert.equal(keyDate.privacy, 'busy');
const keyStart = new Date(keyDate.occurred_at as string);
const keyEnd = new Date(keyDate.ends_at as string);
assert.equal(keyStart.getDate(), 31);
assert.equal(keyStart.getHours(), 0);
assert.equal(keyEnd.getDate(), 31);
assert.equal(keyEnd.getHours(), 23);
assert.equal(keyEnd.getMinutes(), 59);

const historicalTask = {
  title: 'Old done task', notes: null, dtstart_at: null, due_at: null,
  completed_at: '2026-10-05T12:00:00.000Z', created_at: '2026-09-01T08:00:00.000Z',
};
const historicalEvent = taskToEventDraft(historicalTask);
assert.equal(historicalEvent.occurred_at, historicalTask.completed_at);
assert.equal(historicalEvent.ends_at, null);
assert.equal(historicalEvent.all_day, false);

const timedTaskBack = eventToTaskDraft({
  title: 'Dentist', notes: 'Card', occurred_at: appointment.start, ends_at: appointment.end,
  all_day: false, privacy: 'partial',
});
assert.equal(timedTaskBack.dtstart_at, appointment.start);
assert.equal(timedTaskBack.due_at, appointment.end);
assert.equal(timedTaskBack.dtstart_all_day, false);
assert.equal(timedTaskBack.due_all_day, false);
assert.equal(timedTaskBack.privacy, 'partial');

// Multi-day all-day event -> all-day task span; single-day all-day -> date-only due.
const spanTask = eventToTaskDraft({
  title: allDayEvent.title, notes: allDayEvent.notes,
  occurred_at: allDayEvent.start, ends_at: allDayEvent.end, all_day: true, privacy: 'full',
});
assert.equal(spanTask.dtstart_all_day, true);
assert.equal(spanTask.due_all_day, true);
assert.ok(spanTask.dtstart_at && spanTask.due_at);
assert.equal(new Date(spanTask.dtstart_at as string).getDate(), 30);
assert.equal(new Date(spanTask.due_at as string).getDate(), 2);
const singleTask = eventToTaskDraft({
  title: singleAllDay.title, notes: singleAllDay.notes,
  occurred_at: singleAllDay.start, ends_at: null, all_day: true, privacy: 'full',
});
assert.equal(singleTask.dtstart_at, null);
assert.equal(singleTask.due_all_day, true);
assert.equal(new Date(singleTask.due_at as string).getDate(), 30);

// Round-trip keeps a timed event's start and end in local fields.
const roundTrip = taskToEventDraft({
  title: 'Round trip', notes: null,
  dtstart_at: timedTaskBack.dtstart_at, dtstart_all_day: false,
  due_at: timedTaskBack.due_at, due_all_day: false,
});
assert.equal(roundTrip.occurred_at, appointment.start);
assert.equal(roundTrip.ends_at, appointment.end);

console.log('calendar entry tests: all passed');
