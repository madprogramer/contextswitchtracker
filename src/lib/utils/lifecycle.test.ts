import assert from 'node:assert/strict';
import {
  goalDateToTaskDue,
  goalLifecycleStatus,
  goalStatusToTaskPatch,
  isTaskCarried,
  nextTaskDueToday,
  taskLifecycleStatus,
  taskNotesFromGoal,
  taskStatusPatch,
  taskStatusToGoalStatus,
} from './lifecycle';

// Goals already carry the canonical lifecycle vocabulary.
assert.equal(goalLifecycleStatus('pending'), 'pending');
assert.equal(goalLifecycleStatus('done'), 'done');
assert.equal(goalLifecycleStatus('failed'), 'failed');
assert.equal(goalLifecycleStatus('carried'), 'carried');

// Carry-over display is based on local calendar days, not exact overdue hours.
const now = new Date(2026, 11, 25, 14, 30, 0);
const yesterdayDue = new Date(2026, 11, 24, 23, 59, 0).toISOString();
const todayDue = new Date(2026, 11, 25, 9, 0, 0).toISOString();
assert.equal(isTaskCarried({ status: 'NEEDS-ACTION', due_at: yesterdayDue }, now), true);
assert.equal(isTaskCarried({ status: 'IN-PROCESS', due_at: yesterdayDue }, now), true);
assert.equal(isTaskCarried({ status: 'COMPLETED', due_at: yesterdayDue }, now), false);
assert.equal(isTaskCarried({ status: 'CANCELLED', due_at: yesterdayDue }, now), false);
assert.equal(isTaskCarried({ status: 'NEEDS-ACTION', due_at: todayDue }, now), false);
assert.equal(isTaskCarried({ status: 'NEEDS-ACTION', due_at: null }, now), false);

assert.equal(taskLifecycleStatus({ status: 'NEEDS-ACTION', due_at: yesterdayDue }, now), 'carried');
assert.equal(taskLifecycleStatus({ status: 'NEEDS-ACTION', due_at: todayDue }, now), 'pending');
assert.equal(taskLifecycleStatus({ status: 'IN-PROCESS', due_at: null }, now), 'in-process');
assert.equal(taskLifecycleStatus({ status: 'COMPLETED', due_at: yesterdayDue }, now), 'done');
assert.equal(taskLifecycleStatus({ status: 'CANCELLED', due_at: null }, now), 'failed');

// Carry over preserves local clock time (including all-day 23:59 convention).
const moved = new Date(nextTaskDueToday(new Date(2026, 11, 22, 14, 0, 0).toISOString(), now));
assert.equal(moved.getFullYear(), 2026);
assert.equal(moved.getMonth(), 11);
assert.equal(moved.getDate(), 25);
assert.equal(moved.getHours(), 14);
assert.equal(moved.getMinutes(), 0);
const allDay = new Date(nextTaskDueToday(new Date(2026, 11, 20, 23, 59, 0).toISOString(), now));
assert.equal(allDay.getDate(), 25);
assert.equal(allDay.getHours(), 23);
assert.equal(allDay.getMinutes(), 59);
assert.equal(nextTaskDueToday('not-a-date', now), 'not-a-date');

// Explicit conversion status mapping both ways.
assert.equal(taskStatusToGoalStatus('COMPLETED'), 'done');
assert.equal(taskStatusToGoalStatus('CANCELLED'), 'failed');
assert.equal(taskStatusToGoalStatus('IN-PROCESS'), 'pending');
assert.equal(taskStatusToGoalStatus('NEEDS-ACTION'), 'pending');

const donePatch = goalStatusToTaskPatch('done', now);
assert.equal(donePatch.status, 'COMPLETED');
assert.equal(donePatch.percent_complete, 100);
assert.equal(donePatch.completed_at, now.toISOString());
assert.deepEqual(goalStatusToTaskPatch('failed', now), {
  status: 'CANCELLED',
  percent_complete: 0,
  completed_at: null,
});
assert.deepEqual(goalStatusToTaskPatch('carried', now), {
  status: 'NEEDS-ACTION',
  percent_complete: 0,
  completed_at: null,
});

// Notes carry goal notes and criterion into task description.
assert.equal(taskNotesFromGoal('  ', '  '), null);
assert.equal(taskNotesFromGoal('Read chapter 2', null), 'Read chapter 2');
assert.equal(taskNotesFromGoal('Read chapter 2', 'notes written'), 'Read chapter 2\n\nDone when: notes written');
assert.equal(taskNotesFromGoal(null, 'notes written'), 'Done when: notes written');

// Goal date becomes local end-of-day date-only due.
const due = goalDateToTaskDue('2026-12-25');
assert.ok(due);
const dueDate = new Date(due!.due_at);
assert.equal(dueDate.getFullYear(), 2026);
assert.equal(dueDate.getMonth(), 11);
assert.equal(dueDate.getDate(), 25);
assert.equal(dueDate.getHours(), 23);
assert.equal(dueDate.getMinutes(), 59);
assert.equal(due!.due_all_day, true);
assert.equal(goalDateToTaskDue('bad'), null);

// Lifecycle status patches bump SEQUENCE and normalize CalDAV fields.
const failed = taskStatusPatch({ sequence: 4 }, 'CANCELLED', now);
assert.deepEqual(failed, {
  status: 'CANCELLED',
  done: false,
  percent_complete: 0,
  completed_at: null,
  sequence: 5,
});
const completed = taskStatusPatch({ sequence: 0 }, 'COMPLETED', now);
assert.equal(completed.done, true);
assert.equal(completed.percent_complete, 100);
assert.equal(completed.completed_at, now.toISOString());
assert.equal(completed.sequence, 1);
const reset = taskStatusPatch({ sequence: 2 }, 'NEEDS-ACTION', now);
assert.equal(reset.done, false);
assert.equal(reset.percent_complete, 0);
assert.equal(reset.completed_at, null);
assert.equal(reset.sequence, 3);

console.log('lifecycle helper tests: all passed');
