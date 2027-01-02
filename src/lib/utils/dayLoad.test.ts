import assert from 'node:assert/strict';
import {
  addDaysToDay,
  applyEventMovesToEvents,
  applyMovesToTasks,
  computeDayLoads,
  dayDiff,
  DEFAULT_LOAD_THRESHOLDS,
  findLoadClusters,
  findNextCalmDay,
  isOpenLoadTask,
  planPushDays,
  planPushToNextCalmDay,
  planSplitDay,
  planWithOverrides,
  shiftIsoDays,
  type LoadEvent,
  type LoadTask,
} from './dayLoad';
import type { TaskDependency } from './taskDependencies';

const iso = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

const task = (over: Partial<LoadTask> & Pick<LoadTask, 'id' | 'title'>): LoadTask => ({
  dtstart_at: null,
  due_at: null,
  status: 'NEEDS-ACTION',
  archived_at: null,
  priority: 0,
  ...over,
});

const edge = (over: Partial<TaskDependency> & Pick<TaskDependency, 'task_id' | 'depends_on_task_id'>): TaskDependency => ({
  id: `${over.task_id}->${over.depends_on_task_id}`,
  kind: 'hard',
  waived_at: null,
  ...over,
});

const event = (over: Partial<LoadEvent> & Pick<LoadEvent, 'id' | 'title' | 'start'>): LoadEvent => ({
  end: null,
  allDay: false,
  eventKind: 'appointment',
  ...over,
});

// ---- Date arithmetic ----
{
  assert.equal(addDaysToDay('2027-01-01', 1), '2027-01-02');
  assert.equal(addDaysToDay('2026-12-31', 1), '2027-01-01');
  assert.equal(dayDiff('2027-01-01', '2027-01-04'), 3);
  assert.equal(dayDiff('2027-01-04', '2027-01-01'), -3);
  const shifted = new Date(shiftIsoDays(iso(2027, 1, 1, 9, 30), 2));
  assert.equal(shifted.getFullYear(), 2027);
  assert.equal(shifted.getMonth(), 0);
  assert.equal(shifted.getDate(), 3);
  assert.equal(shifted.getHours(), 9);
  assert.equal(shifted.getMinutes(), 30);
}

// ---- Roles, counts, intensity and events ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = [
    task({
      id: 'a',
      title: 'Start then due',
      dtstart_at: iso(2027, 1, 1, 9),
      due_at: iso(2027, 1, 3, 17),
      status: 'IN-PROCESS',
    }),
    task({ id: 'b', title: 'Start only', dtstart_at: iso(2027, 1, 1, 10) }),
    task({ id: 'c', title: 'Due only', due_at: iso(2027, 1, 2, 23, 59) }),
    task({ id: 'd', title: 'Done', due_at: iso(2027, 1, 1, 12), status: 'COMPLETED' }),
    task({ id: 'e', title: 'Archived', due_at: iso(2027, 1, 1, 12), archived_at: iso(2026, 12, 30) }),
    task({ id: 'f', title: 'Unscheduled' }),
  ];
  const events: LoadEvent[] = [
    event({ id: 'ev1', title: 'Appointment', start: iso(2027, 1, 1, 14) }),
    event({ id: 'evlog', title: 'Timeline log', start: iso(2027, 1, 1, 15), eventKind: 'log' }),
    event({
      id: 'ev2',
      title: 'Offsite',
      start: iso(2027, 1, 2, 0),
      end: iso(2027, 1, 3, 23, 59),
      allDay: true,
    }),
  ];
  const loads = computeDayLoads({ days, tasks, events });
  const [jan1, jan2, jan3, jan4] = loads;

  assert.equal(jan1.counts.starting, 2);
  assert.equal(jan1.counts.ongoing, 0);
  assert.equal(jan1.counts.due, 0);
  assert.equal(jan1.counts.events, 1); // timeline log excluded
  assert.equal(jan1.score, 3); // 2 tasks + event
  assert.equal(jan1.level, 'busy');

  assert.equal(jan2.counts.due, 1); // due-only task
  assert.equal(jan2.counts.ongoing, 1); // Start then due spans through
  assert.equal(jan2.counts.events, 1);
  assert.equal(jan2.score, 3);
  assert.equal(jan2.level, 'busy');

  assert.equal(jan3.counts.due, 1); // Start then due ends
  assert.equal(jan3.counts.ongoing, 0);
  assert.equal(jan3.counts.events, 1);
  assert.equal(jan3.score, 2);
  assert.equal(jan3.level, 'calm');

  assert.equal(jan4.score, 0);
  assert.equal(jan4.level, 'calm');

  assert.equal(isOpenLoadTask(task({ id: 'x', title: 'x', status: 'CANCELLED' })), false);
  assert.equal(isOpenLoadTask(task({ id: 'x', title: 'x', status: 'IN-PROCESS' })), true);

  // Custom thresholds.
  const strict = computeDayLoads({ days, tasks, events, thresholds: { busy: 2, cluttered: 3 } });
  assert.equal(strict[0].level, 'cluttered');
  assert.equal(strict[2].level, 'busy');
  assert.equal(DEFAULT_LOAD_THRESHOLDS.busy, 3);
  assert.equal(DEFAULT_LOAD_THRESHOLDS.cluttered, 5);
}

// ---- Pending multi-day windows only occupy start/due days; only IN-PROCESS spans count as ongoing ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03'];
  const tasks = [
    task({ id: 'pending', title: 'Pending span', dtstart_at: iso(2027, 1, 1, 9), due_at: iso(2027, 1, 3, 17) }),
    task({
      id: 'active',
      title: 'Active span',
      dtstart_at: iso(2027, 1, 1, 9),
      due_at: iso(2027, 1, 3, 17),
      status: 'IN-PROCESS',
    }),
  ];
  const loads = computeDayLoads({ days, tasks });
  assert.equal(loads[1].counts.ongoing, 1);
  assert.deepEqual(loads[1].tasks.map((entry) => entry.task.id), ['active']);
  assert.equal(loads[0].counts.starting, 2);
  assert.equal(loads[2].counts.due, 2);
}

// ---- Blocked/ready dependency synergy in loads ----
{
  const days = ['2027-01-01'];
  const tasks = [
    task({ id: 'p', title: 'Prereq', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'b', title: 'Blocked', due_at: iso(2027, 1, 1, 15) }),
  ];
  const dependencies = [edge({ task_id: 'b', depends_on_task_id: 'p' })];
  const [load] = computeDayLoads({ days, tasks, dependencies });
  assert.equal(load.counts.blocked, 1);
  const blocked = load.tasks.find((entry) => entry.task.id === 'b');
  assert.equal(blocked?.blocked, true);
  assert.deepEqual(blocked?.blockingPrerequisiteIds, ['p']);
  const prereq = load.tasks.find((entry) => entry.task.id === 'p');
  assert.equal(prereq?.blocked, false);
}

// ---- Clusters and next calm day ----
{
  const base = { tasks: [] as LoadTask[], events: [] as LoadEvent[] };
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'];
  const tasks: LoadTask[] = [
    // 3 tasks on Jan 1, Jan 2 (busy), 5 on Jan 3 (cluttered), 1 on Jan 4 (calm)
    ...Array.from({ length: 3 }, (_, i) => task({ id: `a${i}`, title: `A${i}`, due_at: iso(2027, 1, 1, 12) })),
    ...Array.from({ length: 3 }, (_, i) => task({ id: `b${i}`, title: `B${i}`, due_at: iso(2027, 1, 2, 12) })),
    ...Array.from({ length: 5 }, (_, i) => task({ id: `c${i}`, title: `C${i}`, due_at: iso(2027, 1, 3, 12) })),
    task({ id: 'd', title: 'D', due_at: iso(2027, 1, 4, 12) }),
  ];
  const loads = computeDayLoads({ ...base, days, tasks });
  assert.equal(loads[0].level, 'busy');
  assert.equal(loads[1].level, 'busy');
  assert.equal(loads[2].level, 'cluttered');
  assert.equal(loads[3].level, 'calm');
  const clusters = findLoadClusters(loads);
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].days, ['2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(clusters[0].peakLevel, 'cluttered');
  assert.equal(clusters[0].peakScore, 5);
  assert.equal(clusters[0].clutteredDays, 1);
  assert.equal(clusters[0].totalScore, 11);
  assert.equal(findNextCalmDay(loads, '2027-01-03'), '2027-01-04');
  assert.equal(findNextCalmDay(loads, '2027-01-04'), '2027-01-05');
  assert.equal(findNextCalmDay(loads, '2027-01-05'), null);
}

// ---- Push: shifts start/due preserving local time and cascades hard dependents ----
{
  const days = ['2027-01-01', '2027-01-02'];
  const tasks: LoadTask[] = [
    task({
      id: 'p',
      title: 'Prerequisite',
      dtstart_at: iso(2027, 1, 1, 9),
      due_at: iso(2027, 1, 1, 17),
      priority: 1,
    }),
    task({
      id: 'd',
      title: 'Dependent hard',
      dtstart_at: iso(2027, 1, 2, 9),
      due_at: iso(2027, 1, 2, 12),
    }),
    task({
      id: 's',
      title: 'Dependent soft',
      dtstart_at: iso(2027, 1, 2, 9),
      due_at: iso(2027, 1, 2, 12),
    }),
    task({ id: 'other', title: 'Other day', due_at: iso(2027, 1, 2, 12) }),
    task({ id: 'done', title: 'Done', due_at: iso(2027, 1, 1, 12), status: 'COMPLETED' }),
    task({ id: 'arch', title: 'Archived', due_at: iso(2027, 1, 1, 12), archived_at: iso(2026, 12, 31) }),
  ];
  const dependencies: TaskDependency[] = [
    edge({ task_id: 'd', depends_on_task_id: 'p', kind: 'hard' }),
    edge({ task_id: 's', depends_on_task_id: 'p', kind: 'soft' }),
  ];
  const plan = planPushDays({ tasks, dependencies, days }, ['2027-01-01'], 1);
  assert.equal(plan.action, 'push');
  assert.equal(plan.moves.length, 2); // p direct + d cascaded; soft dependent only warns
  const pMove = plan.moves.find((m) => m.taskId === 'p')!;
  assert.equal(pMove.reason, 'push');
  assert.equal(pMove.fromDay, '2027-01-01');
  assert.equal(pMove.toDay, '2027-01-02');
  assert.equal(new Date(pMove.toStart!).getHours(), 9);
  assert.equal(new Date(pMove.toDue!).getDate(), 2);
  const dMove = plan.moves.find((m) => m.taskId === 'd')!;
  assert.equal(dMove.reason, 'dependency');
  assert.equal(dMove.causedByTaskId, 'p');
  assert.equal(dMove.causedByTitle, 'Prerequisite');
  // Dependent initially started Jan 2 09:00, before the prerequisite's new Jan 2 17:00 finish,
  // so it cascades one day later (Jan 3 09:00 → Jan 3 12:00).
  assert.ok(Date.parse(dMove.toStart!) >= Date.parse(pMove.toDue!));
  assert.ok(Date.parse(dMove.toDue!) > Date.parse(pMove.toDue!));
  // Soft dependent is advisory only: not moved, but warned.
  assert.equal(plan.moves.some((m) => m.taskId === 's'), false);
  assert.ok(plan.warnings.some((w) => w.includes('Soft dependency')));
  // Other day, completed and archived are untouched.
  assert.equal(plan.moves.some((m) => m.taskId === 'other'), false);
  assert.equal(plan.moves.some((m) => m.taskId === 'done'), false);
  assert.equal(plan.moves.some((m) => m.taskId === 'arch'), false);
  // Out-of-horizon warning for cascaded Jan 3 due.
  assert.ok(plan.warnings.some((w) => w.includes('beyond the horizon')));

  // Applying moves keeps other fields and lands dates.
  const after = applyMovesToTasks(tasks, plan.moves);
  const pAfter = after.find((t) => t.id === 'p')!;
  assert.equal(pAfter.due_at, pMove.toDue);
  assert.equal(after.find((t) => t.id === 'other')!.due_at, iso(2027, 1, 2, 12));
}

// ---- Push does not double-shift a directly pushed task that was cascaded earlier ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = [
    task({ id: 'p', title: 'Prereq', due_at: iso(2027, 1, 1, 17) }),
    task({ id: 'd', title: 'Dependent same day', dtstart_at: iso(2027, 1, 1, 18), due_at: iso(2027, 1, 1, 20) }),
  ];
  const dependencies = [edge({ task_id: 'd', depends_on_task_id: 'p' })];
  const plan = planPushDays({ tasks, dependencies, days }, ['2027-01-01'], 1);
  const pMove = plan.moves.find((m) => m.taskId === 'p')!;
  const dMove = plan.moves.find((m) => m.taskId === 'd')!;
  // P moves Jan 1 -> Jan 2 17:00; D must land after that (Jan 2 18:00) and is not shifted again.
  assert.equal(dMove.toStart, iso(2027, 1, 2, 18));
  assert.ok(Date.parse(dMove.toStart!) >= Date.parse(pMove.toDue!));
  assert.equal(dMove.toDay, '2027-01-02');
}

// ---- Push moves events too; ongoing spans stay put and warn if the day stays loaded ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03'];
  const tasks = [
    task({
      id: 'span',
      title: 'Ongoing',
      dtstart_at: iso(2026, 12, 31, 9),
      due_at: iso(2027, 1, 3, 17),
      status: 'IN-PROCESS',
    }),
    task({ id: 'anchored', title: 'Anchored', due_at: iso(2027, 1, 2, 12) }),
  ];
  const events = [
    event({ id: 'e1', title: 'Event 1', start: iso(2027, 1, 2, 9), end: iso(2027, 1, 2, 10) }),
    event({ id: 'e2', title: 'Event 2', start: iso(2027, 1, 2, 11), end: iso(2027, 1, 2, 12) }),
  ];
  const plan = planPushDays({ tasks, events, dependencies: [], days }, ['2027-01-02'], 1);
  assert.deepEqual(plan.moves.map((m) => m.taskId), ['anchored']);
  assert.deepEqual(plan.eventMoves.map((m) => m.eventId), ['e1', 'e2']);
  assert.ok(plan.eventMoves.every((m) => m.toDay === '2027-01-03'));
  assert.equal(plan.eventMoves[0].toStart, iso(2027, 1, 3, 9));
  assert.equal(plan.eventMoves[0].toEnd, iso(2027, 1, 3, 10));
  assert.equal(plan.warnings.some((w) => w.includes('still has load')), false);

  // With four ongoing spans left behind, the day still warns after tasks/events move.
  const heavyTasks = [
    ...Array.from({ length: 4 }, (_, i) =>
      task({
        id: `span${i}`,
        title: `Ongoing ${i}`,
        dtstart_at: iso(2026, 12, 31, 9),
        due_at: iso(2027, 1, 3, 17),
        status: 'IN-PROCESS',
      }),
    ),
    task({ id: 'anchored', title: 'Anchored', due_at: iso(2027, 1, 2, 12) }),
  ];
  const heavy = planPushDays({ tasks: heavyTasks, events, dependencies: [], days }, ['2027-01-02'], 1);
  assert.ok(heavy.warnings.some((w) => w.includes('still has load 4')));
}

// ---- Push ignores waived edges and handles non-conflicting dependents ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks = [
    task({ id: 'p', title: 'Prereq', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'd', title: 'Done dependent', due_at: iso(2027, 1, 1, 14), status: 'COMPLETED' }),
    task({ id: 'w', title: 'Waived dependent', due_at: iso(2027, 1, 2, 14) }),
    task({ id: 'late', title: 'Later dependent', due_at: iso(2027, 1, 4, 14) }),
  ];
  const dependencies: TaskDependency[] = [
    edge({ task_id: 'd', depends_on_task_id: 'p', kind: 'hard' }),
    edge({ task_id: 'w', depends_on_task_id: 'p', kind: 'hard', waived_at: iso(2026, 12, 31) }),
    edge({ task_id: 'late', depends_on_task_id: 'p', kind: 'hard' }),
  ];
  const plan = planPushDays({ tasks, dependencies, days }, ['2027-01-01'], 1);
  assert.deepEqual(plan.moves.map((m) => m.taskId), ['p']);
  assert.equal(plan.warnings.length, 0);
}

// ---- Push to next calm day ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = [
    ...Array.from({ length: 3 }, (_, i) => task({ id: `a${i}`, title: `A${i}`, due_at: iso(2027, 1, 1, 12) })),
    ...Array.from({ length: 3 }, (_, i) => task({ id: `b${i}`, title: `B${i}`, due_at: iso(2027, 1, 2, 12) })),
  ];
  const plan = planPushToNextCalmDay({ tasks, dependencies: [], days }, '2027-01-01');
  // Jan 2 busy (3), Jan 3 calm -> shift by 2 days.
  assert.equal(plan.moves.length, 3);
  assert.ok(plan.moves.every((m) => m.shiftDays === 2 && m.toDay === '2027-01-03'));
  const none = planPushToNextCalmDay({ tasks: [], dependencies: [], days: ['2027-01-01'] }, '2027-01-01');
  assert.equal(none.moves.length, 0);
  assert.ok(none.warnings.length > 0);
}

// ---- Split spreads clutter across later days ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'];
  const tasks: LoadTask[] = [
    ...Array.from({ length: 5 }, (_, i) =>
      task({
        id: `t${i}`,
        title: `Task ${i}`,
        due_at: iso(2027, 1, 1, 12),
        priority: i === 0 ? 1 : 0,
      }),
    ),
  ];
  const plan = planSplitDay({ tasks, dependencies: [], days }, '2027-01-01');
  assert.equal(plan.action, 'split');
  // Capacity defaults to busy threshold 3: keep 3 on Jan 1, pack the 2 moved tasks onto Jan 2 (score 2 ≤ 3).
  const afterTaskArray = applyMovesToTasks(tasks, plan.moves);
  const loads = computeDayLoads({ days, tasks: afterTaskArray });
  assert.equal(loads[0].score, 3);
  assert.equal(loads[1].score, 2);
  assert.equal(loads[2].score, 0);
  assert.equal(plan.moves.length, 2);
  assert.ok(plan.moves.every((m) => m.reason === 'split'));
  // Highest priority task is kept on the cluttered day.
  assert.equal(loads[0].tasks.some((entry) => entry.task.id === 't0'), true);
  assert.equal(plan.moves.some((m) => m.taskId === 't0'), false);
  assert.equal(loads[0].level, 'busy');
}

// ---- Split can spread due tasks that have an earlier start date (pending multi-day windows) ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = Array.from({ length: 5 }, (_, i) =>
    task({
      id: `span${i}`,
      title: `Pending span ${i}`,
      dtstart_at: iso(2026, 12, 19, 0),
      due_at: iso(2027, 1, 1, 23, 59),
    }),
  );
  const plan = planSplitDay({ tasks, dependencies: [], days }, '2027-01-01');
  assert.equal(plan.moves.length, 2);
  assert.ok(plan.moves.every((m) => m.reason === 'split'));
  const afterTasks = applyMovesToTasks(tasks, plan.moves);
  const loads = computeDayLoads({ days, tasks: afterTasks });
  assert.equal(loads[0].score, 3);
  assert.equal(loads[1].score, 2);
}

// ---- Split respects dependencies: prerequisite kept or dependent cascaded ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = [
    task({ id: 'p', title: 'Prereq', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'd1', title: 'Dependent 1', dtstart_at: iso(2027, 1, 1, 13), due_at: iso(2027, 1, 1, 15) }),
    task({ id: 'x', title: 'Extra 1', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'y', title: 'Extra 2', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'z', title: 'Extra 3', due_at: iso(2027, 1, 1, 12) }),
  ];
  const dependencies = [edge({ task_id: 'd1', depends_on_task_id: 'p', kind: 'hard' })];
  const plan = planSplitDay({ tasks, dependencies, days }, '2027-01-01');
  const afterTasks = applyMovesToTasks(tasks, plan.moves);
  const loads = computeDayLoads({ days, tasks: afterTasks, dependencies });
  assert.ok(loads[0].score <= 3);
  const pAfter = afterTasks.find((t) => t.id === 'p')!;
  const d1After = afterTasks.find((t) => t.id === 'd1')!;
  // Precedence holds: dependent starts at/after prerequisite due and finishes after it.
  assert.ok(Date.parse(d1After.dtstart_at!) >= Date.parse(pAfter.due_at!));
  assert.ok(Date.parse(d1After.due_at!) > Date.parse(pAfter.due_at!));
}

// ---- Split moves events too; ongoing spans stay and warn when still over capacity ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'];
  const tasks: LoadTask[] = [
    ...Array.from({ length: 4 }, (_, i) =>
      task({
        id: `span${i}`,
        title: `Ongoing ${i}`,
        dtstart_at: iso(2026, 12, 31, 9),
        due_at: iso(2027, 1, 2, 17),
        status: 'IN-PROCESS',
      }),
    ),
    task({ id: 'one', title: 'One', due_at: iso(2027, 1, 1, 12) }),
  ];
  const events: LoadEvent[] = [
    ...Array.from({ length: 3 }, (_, i) =>
      event({ id: `e${i}`, title: `Event ${i}`, start: iso(2027, 1, 1, 9 + i) }),
    ),
  ];
  const plan = planSplitDay({ tasks, events, dependencies: [], days }, '2027-01-01');
  assert.deepEqual(plan.moves.map((m) => m.taskId), ['one']);
  assert.equal(plan.eventMoves.length, 3);
  assert.ok(plan.eventMoves.every((m) => m.toDay > '2027-01-01'));
  // Four ongoing spans remain on Jan 1 (load 4 > capacity 3).
  assert.ok(plan.warnings.some((w) => w.includes('still has load 4')));
}

// ---- Split can clear an events-only cluttered day ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03'];
  const events: LoadEvent[] = Array.from({ length: 5 }, (_, i) =>
    event({ id: `e${i}`, title: `Event ${i}`, start: iso(2027, 1, 1, 9 + i) }),
  );
  const plan = planSplitDay({ tasks: [], events, dependencies: [], days }, '2027-01-01');
  assert.equal(plan.moves.length, 0);
  assert.equal(plan.eventMoves.length, 2);
  assert.ok(plan.eventMoves.every((m) => m.toDay === '2027-01-02'));
  const afterEvents = applyEventMovesToEvents(events, plan.eventMoves);
  const loads = computeDayLoads({ days, tasks: [], events: afterEvents });
  assert.equal(loads[0].score, 3);
  assert.equal(loads[1].score, 2);
}

// ---- Recurring event moves shift every expanded occurrence and warn about the series ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03'];
  const events: LoadEvent[] = [
    event({
      id: 'ser~1',
      title: 'Daily standup',
      start: iso(2027, 1, 1, 9),
      end: iso(2027, 1, 1, 9, 30),
      seriesId: 'ser',
      seriesStart: iso(2027, 1, 1, 9),
      seriesEnd: iso(2027, 1, 1, 9, 30),
      recurrence: 'daily',
    }),
    event({
      id: 'ser~2',
      title: 'Daily standup',
      start: iso(2027, 1, 2, 9),
      end: iso(2027, 1, 2, 9, 30),
      seriesId: 'ser',
      seriesStart: iso(2027, 1, 1, 9),
      seriesEnd: iso(2027, 1, 1, 9, 30),
      recurrence: 'daily',
    }),
  ];
  const plan = planPushDays({ tasks: [], events, dependencies: [], days }, ['2027-01-01'], 1);
  assert.equal(plan.eventMoves.length, 1);
  assert.equal(plan.eventMoves[0].eventId, 'ser');
  assert.equal(plan.eventMoves[0].recurring, true);
  assert.equal(plan.eventMoves[0].fromStart, iso(2027, 1, 1, 9));
  assert.equal(plan.eventMoves[0].toStart, iso(2027, 1, 2, 9));
  assert.ok(plan.warnings.some((w) => w.includes('whole series')));
  const afterEvents = applyEventMovesToEvents(events, plan.eventMoves);
  const loads = computeDayLoads({ days, tasks: [], events: afterEvents });
  assert.equal(loads[0].score, 0);
  assert.equal(loads[1].score, 1);
  assert.equal(loads[2].score, 1);
}

// ---- Preview overrides: move earlier, keep original, and re-cascade hard dependencies ----
{
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
  const tasks: LoadTask[] = [
    task({ id: 'p', title: 'Prereq', due_at: iso(2027, 1, 1, 12) }),
    task({ id: 'd', title: 'Dependent', dtstart_at: iso(2027, 1, 1, 13), due_at: iso(2027, 1, 1, 15) }),
    task({ id: 'late', title: 'Later', due_at: iso(2027, 1, 3, 12) }),
  ];
  const dependencies = [edge({ task_id: 'd', depends_on_task_id: 'p', kind: 'hard' })];
  const events = [event({ id: 'ev', title: 'Appointment', start: iso(2027, 1, 3, 10), end: iso(2027, 1, 3, 11) })];
  const ctx = { tasks, events, dependencies, days };
  const base = planPushDays(ctx, ['2027-01-03'], 1);
  assert.equal(base.eventMoves[0].toDay, '2027-01-04');
  assert.equal(base.moves.find((m) => m.taskId === 'late')!.toDay, '2027-01-04');

  // Override the event and task to move earlier (Jan 2) instead.
  const earlier = planWithOverrides(ctx, base, {
    taskTargets: { late: '2027-01-02' },
    eventTargets: { ev: '2027-01-02' },
  });
  assert.equal(earlier.eventMoves.find((m) => m.eventId === 'ev')!.toDay, '2027-01-02');
  assert.equal(earlier.eventMoves.find((m) => m.eventId === 'ev')!.shiftDays, -1);
  assert.equal(earlier.moves.find((m) => m.taskId === 'late')!.toDay, '2027-01-02');

  // Keeping the event on its original day removes that move.
  const kept = planWithOverrides(ctx, base, { eventTargets: { ev: null } });
  assert.equal(kept.eventMoves.length, 0);

  // Pushing a dependent earlier than its prerequisite cascades it after the prerequisite.
  const basePush = planPushDays(ctx, ['2027-01-01'], 1);
  const depEarlier = planWithOverrides(ctx, basePush, { taskTargets: { d: '2027-01-01' } });
  const pAfter = applyMovesToTasks(tasks, depEarlier.moves).find((t) => t.id === 'p')!;
  const dAfter = applyMovesToTasks(tasks, depEarlier.moves).find((t) => t.id === 'd')!;
  assert.ok(Date.parse(dAfter.dtstart_at!) >= Date.parse(pAfter.due_at!));
  assert.ok(Date.parse(dAfter.due_at!) > Date.parse(pAfter.due_at!));
  assert.equal(depEarlier.moves.find((m) => m.taskId === 'd')!.reason, 'dependency');
}

// ---- Longer horizons let split spread a large backlog without horizon warnings ----
{
  const days = Array.from({ length: 90 }, (_, i) => addDaysToDay('2027-01-01', i));
  const tasks: LoadTask[] = Array.from({ length: 40 }, (_, i) =>
    task({ id: `t${i}`, title: `Task ${i}`, due_at: iso(2027, 1, 1, 12) }),
  );
  const plan = planSplitDay({ tasks, dependencies: [], days }, '2027-01-01');
  assert.equal(plan.moves.length, 37);
  assert.equal(plan.warnings.some((w) => w.includes('horizon')), false);
  const afterTasks = applyMovesToTasks(tasks, plan.moves);
  const loads = computeDayLoads({ days, tasks: afterTasks });
  assert.equal(loads[0].score, 3);
  assert.ok(loads.every((load) => load.score <= 3));
}

// ---- Split leaves already-calm day untouched ----
{
  const days = ['2027-01-01', '2027-01-02'];
  const plan = planSplitDay({ tasks: [task({ id: 'a', title: 'A', due_at: iso(2027, 1, 1, 12) })], dependencies: [], days }, '2027-01-01');
  assert.equal(plan.moves.length, 0);
  assert.ok(plan.warnings.some((w) => w.includes('within capacity')));
}

console.log('dayLoad tests passed');
