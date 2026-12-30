import assert from 'node:assert/strict';
import { loadFeedItems } from './calendar-feed';
import { checkShareAttachmentAccess } from './share-attachments';

type QueryOp = { method: string; args: unknown[] };
type QueryLog = { table: string; ops: QueryOp[] };
type QueryResult = { data: unknown[] | Record<string, unknown> | null; error: { message: string } | null };

function mockAdmin(handler: (table: string, ops: QueryOp[]) => QueryResult) {
  const logs: QueryLog[] = [];
  const admin = {
    from(table: string) {
      const ops: QueryOp[] = [];
      logs.push({ table, ops });
      const builder: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'is', 'in', 'gte', 'lte', 'lt', 'order', 'limit', 'not', 'or', 'maybeSingle', 'single']) {
        builder[method] = (...args: unknown[]) => {
          ops.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (v: QueryResult) => unknown, reject: (e: unknown) => unknown) => {
        try {
          resolve(handler(table, ops));
        } catch (err) {
          reject(err);
        }
      };
      return builder;
    },
  };
  return { admin: admin as never, logs };
}

const since = '2026-12-01T00:00:00.000Z';
const until = '2026-12-31T23:59:59.000Z';
const eventRow = (over: Record<string, unknown>) => ({
  id: 'ev', title: 'Event', notes: null, occurred_at: '2026-12-10T09:00:00.000Z', updated_at: '2026-12-10T09:00:00.000Z',
  kind: 'log', ends_at: null, all_day: false, location: null, recurrence: null, privacy: 'full', source_task_id: null,
  ...over,
});
const taskRow = (over: Record<string, unknown>) => ({
  id: 'task', uid: 'uid-task', title: 'Task', notes: null, dtstart_at: null, due_at: null, priority: 0,
  status: 'NEEDS-ACTION', percent_complete: 0, completed_at: null, sequence: 0, source_event_id: null,
  created_at: '2026-12-01T08:00:00.000Z', closed_at: null, outcome_note: null, archived_at: null,
  list_id: null, updated_at: '2026-12-10T08:00:00.000Z', privacy: 'full',
  ...over,
});

// Server feed: archived tasks excluded, closed tasks windowed by closed_at (not
// mutable updated_at), linked pairs coalesced, and an archived task never leaks
// even if a row slips through (defense in depth via logicalScheduleItems).
{
  const openRows = [
    taskRow({ id: 'task-active', source_event_id: 'ev-linked' }),
  ];
  const closedRows = [
    // Within window by explicit closed_at.
    taskRow({
      id: 'task-closed-in', status: 'COMPLETED', closed_at: '2026-12-10T12:00:00.000Z',
      completed_at: '2026-12-10T12:00:00.000Z', updated_at: '2026-12-11T12:00:00.000Z',
    }),
    // Closed before the window, but edited/updated inside it: must NOT reappear.
    taskRow({
      id: 'task-closed-out', status: 'COMPLETED', closed_at: '2026-10-01T12:00:00.000Z',
      completed_at: '2026-10-01T12:00:00.000Z', updated_at: '2026-12-15T12:00:00.000Z',
    }),
    // Archived task returned by the mock despite the SQL predicate; projection drops it.
    taskRow({
      id: 'task-archived', status: 'COMPLETED', closed_at: '2026-12-05T12:00:00.000Z',
      archived_at: '2026-12-06T12:00:00.000Z',
    }),
  ];
  const eventRows = [
    eventRow({ id: 'ev-linked', title: 'Linked event' }),
    eventRow({ id: 'ev-from-archived', title: 'Converted event', source_task_id: 'task-archived' }),
  ];

  const { admin, logs } = mockAdmin((table, ops) => {
    if (table === 'events') return { data: eventRows, error: null };
    if (table === 'tasks') {
      const statusOp = ops.find((o) => o.method === 'in' && o.args[0] === 'status');
      const statuses = (statusOp?.args[1] as string[] | undefined) ?? [];
      if (statuses.includes('COMPLETED')) {
        const gte = ops.find((o) => o.method === 'gte');
        const cutoff = gte ? String(gte.args[1]) : since;
        return {
          data: closedRows.filter((r) => String(r.closed_at ?? '') >= cutoff),
          error: null,
        };
      }
      return { data: openRows, error: null };
    }
    return { data: [], error: null };
  });

  const { items, errors } = await loadFeedItems(
    admin,
    'user-1',
    { since, until },
    { events: true, tasks: true, interruptions: false },
    { withPrivacy: true },
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(
    items.map((i) => `${i.kind}:${i.id}`).sort(),
    ['event:ev-from-archived', 'task:task-active', 'task:task-closed-in'],
  );

  const taskQueries = logs.filter((l) => l.table === 'tasks');
  assert.equal(taskQueries.length, 2);
  for (const q of taskQueries) {
    assert.ok(
      q.ops.some((o) => o.method === 'is' && o.args[0] === 'archived_at' && o.args[1] === null),
      'tasks query must exclude archived_at rows',
    );
  }
  const closedQuery = taskQueries.find((q) =>
    q.ops.some((o) => o.method === 'in' && o.args[0] === 'status' && (o.args[1] as string[]).includes('COMPLETED')),
  );
  assert.ok(closedQuery, 'closed tasks query must exist');
  assert.ok(
    closedQuery.ops.some((o) => o.method === 'gte' && o.args[0] === 'closed_at' && o.args[1] === since),
    'closed tasks must be windowed by closed_at',
  );
  assert.ok(
    !closedQuery.ops.some((o) => o.method === 'gte' && o.args[0] === 'updated_at'),
    'closed tasks must not be windowed by mutable updated_at',
  );
}

// Server feed projects RFC 9253 dependency relations between included tasks only.
{
  const taskA = taskRow({ id: 'task-a', uid: 'uid-a', title: 'Task A' });
  const taskB = taskRow({ id: 'task-b', uid: 'uid-b', title: 'Task B' });
  const dependency = {
    id: 'dep-1', user_id: 'user-1', task_id: 'task-b', depends_on_task_id: 'task-a',
    kind: 'hard', note: null, waived_at: null, created_at: '2026-12-10T08:00:00.000Z',
  };
  const { admin, logs } = mockAdmin((table) => {
    if (table === 'tasks') return { data: [taskA, taskB], error: null };
    if (table === 'task_dependencies') return { data: [dependency], error: null };
    return { data: [], error: null };
  });
  const { items, errors } = await loadFeedItems(
    admin,
    'user-1',
    { since, until },
    { events: false, tasks: true, interruptions: false },
  );
  assert.deepEqual(errors, []);
  const a = items.find((i) => i.kind === 'task' && i.id === 'task-a');
  const b = items.find((i) => i.kind === 'task' && i.id === 'task-b');
  assert.ok(a && a.kind === 'task');
  assert.ok(b && b.kind === 'task');
  assert.deepEqual(a.related, [{ reltype: 'FINISHTOSTART', uid: 'uid-b' }]);
  assert.deepEqual(b.related, [{ reltype: 'DEPENDS-ON', uid: 'uid-a' }]);
  const depQuery = logs.find((l) => l.table === 'task_dependencies');
  assert.ok(depQuery, 'feed must load the owner dependency graph');
  assert.ok(depQuery.ops.some((o) => o.method === 'eq' && o.args[0] === 'user_id' && o.args[1] === 'user-1'));
}

// Share attachment check fails closed for archived tasks (and keeps working for active ones).
{
  const share = {
    id: 'share-1',
    user_id: 'user-1',
    level: 'full',
    include_events: true,
    include_tasks: true,
    include_interruptions: true,
    include_exif: true,
    time_zone: 'UTC',
  };
  const archived = taskRow({ id: 'task-archived', archived_at: '2026-12-06T12:00:00.000Z' });
  const { admin: archiveAdmin, logs: archiveLogs } = mockAdmin((table) => {
    if (table === 'tasks') return { data: archived, error: null };
    return { data: null, error: null };
  });
  const denied = await checkShareAttachmentAccess(archiveAdmin, share, {
    task_id: 'task-archived',
    event_id: null,
    goal_id: null,
  });
  assert.deepEqual(denied, { ok: false, reason: 'task is archived' });
  assert.equal(archiveLogs.some((l) => l.table === 'day_privacy'), false, 'archived task short-circuits before day lights');

  const active = taskRow({ id: 'task-active', status: 'COMPLETED', closed_at: '2026-12-10T12:00:00.000Z' });
  const { admin: activeAdmin } = mockAdmin((table) => {
    if (table === 'tasks') return { data: active, error: null };
    if (table === 'day_privacy') return { data: null, error: null };
    return { data: null, error: null };
  });
  const allowed = await checkShareAttachmentAccess(activeAdmin, share, {
    task_id: 'task-active',
    event_id: null,
    goal_id: null,
  });
  assert.deepEqual(allowed, { ok: true, stripExif: false });

  const { admin: redAdmin } = mockAdmin((table) => {
    if (table === 'tasks') return { data: taskRow({ id: 'task-red', privacy: 'busy' }), error: null };
    if (table === 'day_privacy') return { data: null, error: null };
    return { data: null, error: null };
  });
  const capped = await checkShareAttachmentAccess(redAdmin, share, {
    task_id: 'task-red',
    event_id: null,
    goal_id: null,
  });
  assert.deepEqual(capped, { ok: false, reason: 'task is not fully transparent' });
}

console.log('calendar feed/share server tests: all passed');
