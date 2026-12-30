import assert from 'node:assert/strict';
import {
  createsDependencyCycle,
  dependencyEdgeState,
  dependencyEdgesFromParsed,
  dependencyFromRow,
  dependencyScheduleWarnings,
  isTaskBlocked,
  isTaskReady,
  taskDependencySummary,
  taskIcsRelations,
  type DependencyTask,
  type TaskDependency,
} from './taskDependencies';
import { buildVTodoCalendar, parseVTodos } from './vtodo';
import { applyPrivacy, scheduleToICS, type ScheduleTask } from './schedule';

const task = (over: Partial<DependencyTask> & Pick<DependencyTask, 'id' | 'title'>): DependencyTask => ({
  uid: `uid-${over.id}`,
  status: 'NEEDS-ACTION',
  archived_at: null,
  due_at: null,
  dtstart_at: null,
  ...over,
});

const edge = (over: Partial<TaskDependency> & Pick<TaskDependency, 'task_id' | 'depends_on_task_id'>): TaskDependency => ({
  id: `${over.task_id}->${over.depends_on_task_id}`,
  kind: 'hard',
  note: null,
  waived_at: null,
  ...over,
});

const byId = (...items: DependencyTask[]) => new Map(items.map((t) => [t.id, t]));

// ---- Satisfaction semantics: only successful, non-archived COMPLETED satisfies ----
{
  const blocked = task({ id: 'b', title: 'Blocked task' });
  const prereqBase = task({ id: 'p', title: 'Prerequisite' });
  const e = edge({ task_id: 'b', depends_on_task_id: 'p' });

  let result = dependencyEdgeState(e, byId(blocked, prereqBase));
  assert.equal(result.state, 'waiting');
  assert.equal(result.active, true);
  assert.equal(result.blocking, true);
  assert.equal(isTaskBlocked(blocked, [e], byId(blocked, prereqBase)), true);
  assert.equal(isTaskReady(blocked, [e], byId(blocked, prereqBase)), false);

  const completed = task({ id: 'p', title: 'Prerequisite', status: 'COMPLETED' });
  result = dependencyEdgeState(e, byId(blocked, completed));
  assert.equal(result.state, 'satisfied');
  assert.equal(result.blocking, false);
  assert.equal(isTaskBlocked(blocked, [e], byId(blocked, completed)), false);
  assert.equal(isTaskReady(blocked, [e], byId(blocked, completed)), true);

  // Failed/cancelled prerequisite does not silently satisfy hard dependency.
  const failed = task({ id: 'p', title: 'Prerequisite', status: 'CANCELLED' });
  result = dependencyEdgeState(e, byId(blocked, failed));
  assert.equal(result.state, 'failed');
  assert.equal(result.blocking, true);

  // Archived prerequisite never satisfies, even if its old status is COMPLETED.
  const archived = task({ id: 'p', title: 'Prerequisite', status: 'COMPLETED', archived_at: '2026-12-20T00:00:00Z' });
  result = dependencyEdgeState(e, byId(blocked, archived));
  assert.equal(result.state, 'unavailable');
  assert.equal(result.blocking, true);

  // Missing prerequisite row (or archived row not loaded) blocks too.
  result = dependencyEdgeState(e, byId(blocked));
  assert.equal(result.state, 'unavailable');
  assert.equal(result.blocking, true);

  // Soft edge is advisory: waiting/failed never blocks readiness.
  const soft = { ...e, kind: 'soft' as const };
  result = dependencyEdgeState(soft, byId(blocked, failed));
  assert.equal(result.state, 'failed');
  assert.equal(result.blocking, false);
  assert.equal(isTaskBlocked(blocked, [soft], byId(blocked, failed)), false);
  assert.equal(isTaskReady(blocked, [soft], byId(blocked, failed)), true);

  // Explicit waiver preserves the edge as audit metadata and unblocks.
  const waived = { ...e, waived_at: '2026-12-21T10:00:00Z' };
  result = dependencyEdgeState(waived, byId(blocked, failed));
  assert.equal(result.state, 'waived');
  assert.equal(result.active, false);
  assert.equal(result.blocking, false);
  assert.equal(isTaskReady(blocked, [waived], byId(blocked, failed)), true);

  // Closed dependent task is neither ready nor blocked.
  const doneDependent = task({ id: 'b', title: 'Blocked task', status: 'COMPLETED' });
  const summary = taskDependencySummary(doneDependent, [e], byId(doneDependent, failed));
  assert.equal(summary.open, false);
  assert.equal(summary.ready, false);
  assert.equal(summary.blocked, false);
  assert.deepEqual(summary.blocks, []);

  // Outgoing view lists active edges where this task is the prerequisite.
  const summaryPrereq = taskDependencySummary(prereqBase, [e, { ...e, id: 'waived', waived_at: '2026-12-21T00:00:00Z' }], byId(blocked, prereqBase));
  assert.equal(summaryPrereq.blocks.length, 1);
}

// ---- Row mapper ----
{
  const row = dependencyFromRow({
    id: 'dep-1', user_id: 'u', task_id: 'b', depends_on_task_id: 'p',
    kind: 'weird', note: 42, created_at: '2026-12-29T10:00:00Z',
  });
  assert.equal(row.kind, 'hard');
  assert.equal(row.note, null);
  assert.equal(row.waived_at, null);
}

// ---- Cycle detection ----
{
  const edges = [
    edge({ task_id: 'a', depends_on_task_id: 'b' }),
    edge({ task_id: 'b', depends_on_task_id: 'c' }),
  ];
  assert.equal(createsDependencyCycle('a', 'a', edges), true);
  assert.equal(createsDependencyCycle('c', 'a', edges), true); // c -> a -> b -> c
  assert.equal(createsDependencyCycle('a', 'd', edges), false);
  assert.equal(createsDependencyCycle('d', 'a', edges), false);
  // Replacing/keeping an existing edge is not falsely flagged as a new cycle.
  assert.equal(createsDependencyCycle('b', 'c', []), false);
}

// ---- RFC 9253 direction and projection ----
{
  const edges = [
    edge({ id: 'hard', task_id: 'blocked', depends_on_task_id: 'prereq', kind: 'hard' }),
    edge({ id: 'soft', task_id: 'other', depends_on_task_id: 'prereq', kind: 'soft' }),
    edge({ id: 'waived', task_id: 'blocked2', depends_on_task_id: 'prereq', kind: 'hard', waived_at: '2026-12-29T00:00:00Z' }),
  ];
  const uids = new Map([
    ['blocked', 'uid-blocked'],
    ['blocked2', 'uid-blocked2'],
    ['other', 'uid-other'],
    ['prereq', 'uid-prereq'],
  ]);
  // Blocked task depends on prerequisite (DEPENDS-ON points at prerequisite).
  assert.deepEqual(taskIcsRelations('blocked', edges, uids), [
    { reltype: 'DEPENDS-ON', uid: 'uid-prereq' },
  ]);
  // Hard prerequisite carries temporal FINISHTOSTART pointing at successor.
  assert.deepEqual(taskIcsRelations('prereq', edges, uids), [
    { reltype: 'FINISHTOSTART', uid: 'uid-blocked' },
  ]);
  // Soft edge only shows DEPENDS-ON on dependent; waived edge is omitted entirely.
  assert.deepEqual(taskIcsRelations('other', edges, uids), [
    { reltype: 'DEPENDS-ON', uid: 'uid-prereq' },
  ]);
  assert.deepEqual(taskIcsRelations('blocked2', edges, uids), []);
}

// ---- VTODO build/parse: RELATED-TO standards + default PARENT ----
{
  const ics = buildVTodoCalendar([
    buildVTodoInput('uid-a', 'Task A', 'uid-b', 'FINISHTOSTART'),
    buildVTodoInput('uid-b', 'Task B', 'uid-a', 'DEPENDS-ON'),
  ]);
  assert.match(ics, /RELATED-TO;RELTYPE=FINISHTOSTART:uid-b\r\n/);
  assert.match(ics, /RELATED-TO;RELTYPE=DEPENDS-ON:uid-a\r\n/);
  // Unfold for parsing checks.
  const parsed = parseVTodos(ics);
  assert.deepEqual(parsed[0].related, [{ reltype: 'FINISHTOSTART', uid: 'uid-b' }]);
  assert.deepEqual(parsed[1].related, [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }]);

  const legacy = parseVTodos(
    'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:child\r\nSUMMARY:Child\r\nRELATED-TO:parent-uid\r\nEND:VTODO\r\nEND:VCALENDAR\r\n',
  );
  assert.equal(legacy[0].parentUid, 'parent-uid');
  assert.equal(legacy[0].related, undefined);

  // Quoted RELTYPE parameter and case-insensitive matching.
  const quoted = parseVTodos(
    'BEGIN:VTODO\r\nUID:t\r\nSUMMARY:T\r\nRELATED-TO;RELTYPE="depends-on":other\r\nEND:VTODO\r\n',
  );
  assert.deepEqual(quoted[0].related, [{ reltype: 'DEPENDS-ON', uid: 'other' }]);

  // Import resolution decodes both directions and prefers hard when both appear.
  const ids = new Map([['uid-a', 'a'], ['uid-b', 'b'], ['uid-other', 'other']]);
  const fromDependsOn = dependencyEdgesFromParsed(
    [{ uid: 'uid-b', related: [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }] }],
    ids,
  );
  assert.deepEqual(fromDependsOn, [{ blockedId: 'b', prerequisiteId: 'a', kind: 'soft' }]);

  const fromTemporal = dependencyEdgesFromParsed(
    [{ uid: 'uid-a', related: [{ reltype: 'FINISHTOSTART', uid: 'uid-b' }] }],
    ids,
  );
  assert.deepEqual(fromTemporal, [{ blockedId: 'b', prerequisiteId: 'a', kind: 'hard' }]);

  const combined = dependencyEdgesFromParsed(
    [
      { uid: 'uid-b', related: [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }] },
      { uid: 'uid-a', related: [{ reltype: 'FINISHTOSTART', uid: 'uid-b' }] },
    ],
    ids,
  );
  assert.deepEqual(combined, [{ blockedId: 'b', prerequisiteId: 'a', kind: 'hard' }]);

  // Self and unresolved UID relations are ignored.
  assert.deepEqual(
    dependencyEdgesFromParsed([{ uid: 'uid-a', related: [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }] }], ids),
    [],
  );
  assert.deepEqual(
    dependencyEdgesFromParsed([{ uid: 'uid-a', related: [{ reltype: 'DEPENDS-ON', uid: 'missing' }] }], ids),
    [],
  );
}

function buildVTodoInput(uid: string, title: string, relatedUid: string, reltype: 'DEPENDS-ON' | 'FINISHTOSTART') {
  return {
    uid,
    title,
    dtstamp: '2026-12-29T12:00:00.000Z',
    related: [{ reltype, uid: relatedUid }],
  };
}

// ---- Advisory scheduling warnings (pure; no date/status history mutation) ----
{
  const blocked = task({
    id: 'b', title: 'Write report',
    dtstart_at: '2026-12-29T08:00:00Z', due_at: '2026-12-29T12:00:00Z',
  });
  const prereq = task({
    id: 'p', title: 'Collect data',
    due_at: '2026-12-30T12:00:00Z', status: 'IN-PROCESS',
  });
  const edges = [edge({ task_id: 'b', depends_on_task_id: 'p' })];
  const snapshotBlocked = JSON.stringify(blocked);
  const snapshotPrereq = JSON.stringify(prereq);
  const snapshotEdges = JSON.stringify(edges);

  const map = byId(blocked, prereq);
  const warnings = dependencyScheduleWarnings(blocked, edges, map);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].state, 'waiting');
  assert.equal(warnings[0].prerequisiteId, 'p');
  assert.equal(warnings[0].suggestedStart, prereq.due_at);
  assert.match(warnings[0].message, /Collect data/);
  assert.match(warnings[0].suggestion, /delegate|Schedule this task/i);
  // Never mutates task dates, statuses, outcomes or edges.
  assert.equal(JSON.stringify(blocked), snapshotBlocked);
  assert.equal(JSON.stringify(prereq), snapshotPrereq);
  assert.equal(JSON.stringify(edges), snapshotEdges);

  // Failed hard prerequisite warns; soft advisory failure does not hard-block.
  const failed = task({ id: 'p', title: 'Collect data', status: 'CANCELLED' });
  const failedWarnings = dependencyScheduleWarnings(blocked, edges, byId(blocked, failed));
  assert.equal(failedWarnings.length, 1);
  assert.match(failedWarnings[0].message, /failed\/cancelled/);
  const softWarnings = dependencyScheduleWarnings(
    blocked,
    [{ ...edges[0], kind: 'soft' }],
    byId(blocked, failed),
  );
  assert.deepEqual(softWarnings, []);

  // Archived prerequisite warns and does not satisfy.
  const archived = task({
    id: 'p', title: 'Collect data', status: 'COMPLETED',
    archived_at: '2026-12-28T00:00:00Z',
  });
  const archivedWarnings = dependencyScheduleWarnings(blocked, edges, byId(blocked, archived));
  assert.equal(archivedWarnings.length, 1);
  assert.match(archivedWarnings[0].message, /archived or missing/);

  // Satisfied/waived prerequisites produce no warning.
  const completed = task({ id: 'p', title: 'Collect data', status: 'COMPLETED' });
  assert.deepEqual(dependencyScheduleWarnings(blocked, edges, byId(blocked, completed)), []);
  const waived = { ...edges[0], waived_at: '2026-12-29T09:00:00Z' };
  assert.deepEqual(dependencyScheduleWarnings(blocked, [waived], byId(blocked, failed)), []);
}

// ---- Privacy and ICS projection strip dependency metadata for redacted tasks ----
{
  const tz = 'UTC';
  const taskA: ScheduleTask = {
    kind: 'task', id: 'a', uid: 'uid-a', title: 'Task A', notes: null,
    dtstart: null, due: '2026-12-30T12:00:00.000Z', priority: 0, status: 'NEEDS-ACTION',
    percentComplete: 0, completedAt: null, sequence: 0, updatedAt: '2026-12-29T12:00:00.000Z',
    related: [{ reltype: 'FINISHTOSTART', uid: 'uid-b' }],
  };
  const taskB: ScheduleTask = {
    ...taskA, id: 'b', uid: 'uid-b', title: 'Task B',
    related: [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }],
  };

  const full = applyPrivacy([taskA, taskB], {
    linkLevel: 'full', dayLevels: new Map(), timeZone: tz, uidSalt: 'salt',
  }) as ScheduleTask[];
  // Full share still exposes relationships, but with salted share UIDs.
  assert.equal(full[0].related?.[0].uid, full[1].uid);
  assert.notEqual(full[0].uid, 'uid-a');
  const fullIcs = scheduleToICS(full, { timeZone: tz });
  assert.match(fullIcs, /RELATED-TO;RELTYPE=FINISHTOSTART:/);
  assert.match(fullIcs, /RELATED-TO;RELTYPE=DEPENDS-ON:/);

  const partial = applyPrivacy([taskA, taskB], {
    linkLevel: 'partial', dayLevels: new Map(), timeZone: tz, uidSalt: 'salt',
  }) as ScheduleTask[];
  assert.equal(partial[0].related, undefined);
  assert.equal(partial[1].related, undefined);
  const partialIcs = scheduleToICS(partial, { timeZone: tz });
  assert.doesNotMatch(partialIcs, /RELATED-TO/);

  // A redacted/missing target suppresses the relationship even if one side is full.
  const mixed = [
    { ...taskA, level: 'full' as const },
    applyPrivacy([taskB], { linkLevel: 'busy', dayLevels: new Map(), timeZone: tz, uidSalt: 'salt' })[0] as ScheduleTask,
  ];
  const mixedIcs = scheduleToICS(mixed, { timeZone: tz });
  assert.doesNotMatch(mixedIcs, /RELATED-TO/);
}

console.log('task dependency tests: all passed');
