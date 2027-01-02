/**
 * Day load / clutter planning for upcoming days.
 *
 * Pure helpers (no Supabase/browser):
 * - compute per-day intensity from active tasks (starting / ongoing / due) and
 *   calendar events; contiguous busy/cluttered days form a cluster.
 * - plan explicit pushes and splits of tasks to later days.
 * - respect precedence dependencies: hard dependents cascade later when a
 *   prerequisite moves so a dependent never lands before its prerequisite;
 *   soft edges only warn. Nothing is moved automatically until the view applies
 *   the returned plan.
 * - never rewrite past dates, statuses, outcomes or history.
 */
import { toLocalDateString } from './date';
import {
  taskDependencySummary,
  type DependencyTask,
  type TaskDependency,
} from './taskDependencies';

export type LoadThresholds = { busy: number; cluttered: number };

/**
 * Day score = active tasks on that day (each counted once) + events on that day.
 * Calm 0..2, busy 3..4, cluttered 5+ with the defaults.
 */
export const DEFAULT_LOAD_THRESHOLDS: LoadThresholds = { busy: 3, cluttered: 5 };

export type LoadLevel = 'calm' | 'busy' | 'cluttered';

export type LoadTask = {
  id: string;
  title: string;
  dtstart_at?: string | null;
  due_at?: string | null;
  dtstart_all_day?: boolean | null;
  due_all_day?: boolean | null;
  status?: string | null;
  archived_at?: string | null;
  priority?: number | null;
  list_id?: string | null;
};

export type LoadEvent = {
  id: string;
  title: string;
  /** Expanded occurrence start (ISO). */
  start: string;
  /** Expanded occurrence end (ISO); for all-day entries an inclusive last date. */
  end?: string | null;
  allDay?: boolean;
  eventKind?: string | null;
  sourceTaskId?: string | null;
  /** Master row id for expanded recurring occurrences. */
  seriesId?: string | null;
  /** Original recurring master start/end (ISO), before expansion. */
  seriesStart?: string | null;
  seriesEnd?: string | null;
  /** Stored ends_at for a non-recurring row (before derived display ends). */
  storedEnd?: string | null;
  recurrence?: string | null;
};

export type LoadTaskRole = 'starting' | 'due' | 'ongoing';

export type DayLoadTask = {
  task: LoadTask;
  role: LoadTaskRole;
  /** True when the task's start falls on this day. */
  starts: boolean;
  /** True when the task's due falls on this day (even if it also starts today). */
  dueToday: boolean;
  blocked: boolean;
  blockingPrerequisiteIds: string[];
};

export type DayLoad = {
  day: string;
  score: number;
  level: LoadLevel;
  tasks: DayLoadTask[];
  events: LoadEvent[];
  counts: {
    starting: number;
    due: number;
    ongoing: number;
    tasks: number;
    events: number;
    blocked: number;
  };
};

export function localDayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return toLocalDateString(d);
}

/** Calendar-day arithmetic on `YYYY-MM-DD` (DST-safe). */
export function addDaysToDay(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return toLocalDateString(new Date(y, m - 1, d + days));
}

/** Whole calendar days from `a` to `b` (b - a). */
export function dayDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

/** Shift an ISO instant by whole local calendar days, preserving local clock time. */
export function shiftIsoDays(iso: string, days: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const shifted = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + days,
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    d.getMilliseconds(),
  );
  return shifted.toISOString();
}

export function taskStartDay(task: Pick<LoadTask, 'dtstart_at'>): string | null {
  return localDayOf(task.dtstart_at);
}

export function taskDueDay(task: Pick<LoadTask, 'due_at'>): string | null {
  return localDayOf(task.due_at);
}

/** Open, non-archived task (VTODO not COMPLETED/CANCELLED). */
export function isOpenLoadTask(task: Pick<LoadTask, 'status' | 'archived_at'>): boolean {
  if (typeof task.archived_at === 'string' && task.archived_at.length > 0) return false;
  return task.status !== 'COMPLETED' && task.status !== 'CANCELLED';
}

/**
 * A task only occupies days between its start and due when it is explicitly
 * in progress (`IN-PROCESS`). Pending tasks with a wide start→due window are
 * shown on their start and due days, not on every day in between.
 */
export function isOngoingLoadTask(task: Pick<LoadTask, 'status'>): boolean {
  return task.status === 'IN-PROCESS';
}

function toDependencyTask(task: LoadTask): DependencyTask {
  return {
    id: task.id,
    title: task.title,
    status: task.status ?? 'NEEDS-ACTION',
    archived_at: task.archived_at ?? null,
    due_at: task.due_at ?? null,
    dtstart_at: task.dtstart_at ?? null,
  };
}

function priorityRank(priority: number | null | undefined): number {
  // RFC 5545: 1 highest ... 9 lowest, 0 undefined.
  if (!priority) return 6;
  return priority;
}

export function computeDayLoads(input: {
  days: string[];
  tasks: LoadTask[];
  events?: LoadEvent[];
  dependencies?: TaskDependency[];
  thresholds?: LoadThresholds;
}): DayLoad[] {
  const { days, tasks, events = [], dependencies = [], thresholds = DEFAULT_LOAD_THRESHOLDS } = input;
  const daySet = new Set(days);
  const tasksById = new Map<string, DependencyTask>(tasks.map((t) => [t.id, toDependencyTask(t)]));

  const tasksByDay = new Map<string, DayLoadTask[]>();
  const eventsByDay = new Map<string, LoadEvent[]>();
  for (const day of days) {
    tasksByDay.set(day, []);
    eventsByDay.set(day, []);
  }

  for (const task of tasks) {
    if (!isOpenLoadTask(task)) continue;
    const startDay = taskStartDay(task);
    const dueDay = taskDueDay(task);
    if (!startDay && !dueDay) continue;
    const summary = taskDependencySummary(toDependencyTask(task), dependencies, tasksById);
    const blocked = summary.blocked;
    const blockingPrerequisiteIds = summary.blocking.map((entry) => entry.edge.depends_on_task_id);
    for (const day of days) {
      if (!daySet.has(day)) continue;
      const starts = startDay === day;
      const dueToday = dueDay === day;
      let role: LoadTaskRole | null = null;
      if (starts) role = 'starting';
      else if (dueToday) role = 'due';
      else if (isOngoingLoadTask(task) && startDay && startDay < day && (!dueDay || day < dueDay)) {
        role = 'ongoing';
      }
      if (!role) continue;
      tasksByDay.get(day)!.push({ task, role, starts, dueToday, blocked, blockingPrerequisiteIds });
    }
  }

  for (const day of days) {
    const entries = tasksByDay.get(day)!;
    entries.sort((a, b) => {
      const roleRank = (r: LoadTaskRole) => (r === 'starting' ? 0 : r === 'due' ? 1 : 2);
      return (
        roleRank(a.role) - roleRank(b.role)
        || priorityRank(a.task.priority) - priorityRank(b.task.priority)
        || a.task.title.localeCompare(b.task.title)
        || a.task.id.localeCompare(b.task.id)
      );
    });
  }

  for (const event of events) {
    // Timeline logs are activity/evidence, not a scheduled obligation; only
    // appointments and key dates add to day load.
    if (event.eventKind === 'log') continue;
    const startDay = localDayOf(event.start);
    if (!startDay) continue;
    if (event.allDay) {
      const endDay = event.end ? localDayOf(event.end) ?? startDay : startDay;
      const lastDay = endDay >= startDay ? endDay : startDay;
      for (const day of days) {
        if (!daySet.has(day)) continue;
        if (day >= startDay && day <= lastDay) eventsByDay.get(day)!.push(event);
      }
    } else if (daySet.has(startDay)) {
      eventsByDay.get(startDay)!.push(event);
    }
  }

  return days.map((day) => {
    const dayTasks = tasksByDay.get(day) ?? [];
    const dayEvents = eventsByDay.get(day) ?? [];
    const score = dayTasks.length + dayEvents.length;
    const level: LoadLevel = score >= thresholds.cluttered
      ? 'cluttered'
      : score >= thresholds.busy
        ? 'busy'
        : 'calm';
    return {
      day,
      score,
      level,
      tasks: dayTasks,
      events: dayEvents,
      counts: {
        starting: dayTasks.filter((entry) => entry.role === 'starting').length,
        due: dayTasks.filter((entry) => entry.role === 'due').length,
        ongoing: dayTasks.filter((entry) => entry.role === 'ongoing').length,
        tasks: dayTasks.length,
        events: dayEvents.length,
        blocked: dayTasks.filter((entry) => entry.blocked).length,
      },
    };
  });
}

export type LoadCluster = {
  id: string;
  days: string[];
  startDay: string;
  endDay: string;
  peakLevel: LoadLevel;
  peakScore: number;
  totalScore: number;
  clutteredDays: number;
};

/** Contiguous runs of busy/cluttered days. */
export function findLoadClusters(
  loads: DayLoad[],
  thresholds: LoadThresholds = DEFAULT_LOAD_THRESHOLDS,
): LoadCluster[] {
  const clusters: LoadCluster[] = [];
  let current: DayLoad[] = [];
  const flush = () => {
    if (current.length === 0) return;
    const peak = current.reduce((best, next) => (next.score > best.score ? next : best), current[0]);
    clusters.push({
      id: `${current[0].day}..${current[current.length - 1].day}`,
      days: current.map((load) => load.day),
      startDay: current[0].day,
      endDay: current[current.length - 1].day,
      peakLevel: peak.level,
      peakScore: peak.score,
      totalScore: current.reduce((sum, load) => sum + load.score, 0),
      clutteredDays: current.filter((load) => load.level === 'cluttered').length,
    });
    current = [];
  };
  for (const load of loads) {
    if (load.score >= thresholds.busy) {
      const prev = current[current.length - 1];
      if (prev && dayDiff(prev.day, load.day) !== 1) flush();
      current.push(load);
    } else {
      flush();
    }
  }
  flush();
  return clusters;
}

export function findNextCalmDay(
  loads: DayLoad[],
  afterDay: string,
  thresholds: LoadThresholds = DEFAULT_LOAD_THRESHOLDS,
): string | null {
  const next = loads.find((load) => load.day > afterDay && load.score < thresholds.busy);
  return next?.day ?? null;
}

export type LoadMove = {
  taskId: string;
  title: string;
  fromStart: string | null;
  fromDue: string | null;
  toStart: string | null;
  toDue: string | null;
  shiftDays: number;
  fromDay: string;
  toDay: string;
  /** Why this task moved: explicit push/split, or a hard-dependency cascade. */
  reason: 'push' | 'split' | 'dependency';
  causedByTaskId?: string;
  causedByTitle?: string;
};

export type LoadEventMove = {
  /** Row id to update: recurring occurrence master id, or the event's own id. */
  eventId: string;
  /** Expanded occurrence this move was anchored to. */
  occurrenceId: string;
  title: string;
  /** Stored master start/end before the move. */
  fromStart: string;
  fromEnd: string | null;
  toStart: string;
  toEnd: string | null;
  shiftDays: number;
  fromDay: string;
  toDay: string;
  allDay: boolean;
  /** True when the row is a recurring series (all occurrences shift together). */
  recurring: boolean;
  reason: 'push' | 'split' | 'manual';
};

export type LoadPlan = {
  action: 'push' | 'split';
  fromDays: string[];
  moves: LoadMove[];
  eventMoves: LoadEventMove[];
  warnings: string[];
};

export type LoadPlanContext = {
  tasks: LoadTask[];
  dependencies: TaskDependency[];
  days: string[];
  events?: LoadEvent[];
  thresholds?: LoadThresholds;
};

type WorkingTask = {
  input: LoadTask;
  startIso: string | null;
  dueIso: string | null;
};

type MoveMeta = {
  reason: LoadMove['reason'];
  causedByTaskId?: string;
};

type EventShiftMeta = {
  delta: number;
  reason: LoadEventMove['reason'];
  anchorOccurrenceId: string;
  fromDay: string;
};

type PlanningState = {
  original: Map<string, WorkingTask>;
  working: Map<string, WorkingTask>;
  meta: Map<string, MoveMeta>;
  eventOriginal: LoadEvent[];
  eventShifts: Map<string, EventShiftMeta>;
  warnings: string[];
};

function workingFromTasks(tasks: LoadTask[]): Map<string, WorkingTask> {
  return new Map(
    tasks.map((task) => [
      task.id,
      {
        input: task,
        startIso: task.dtstart_at ?? null,
        dueIso: task.due_at ?? null,
      },
    ]),
  );
}

function cloneWorking(source: Map<string, WorkingTask>): Map<string, WorkingTask> {
  return new Map(
    Array.from(source.entries()).map(([id, w]) => [id, { input: w.input, startIso: w.startIso, dueIso: w.dueIso }]),
  );
}

function cloneState(state: PlanningState): PlanningState {
  return {
    original: state.original,
    working: cloneWorking(state.working),
    meta: new Map(Array.from(state.meta.entries()).map(([id, meta]) => [id, { ...meta }])),
    eventOriginal: state.eventOriginal,
    eventShifts: new Map(Array.from(state.eventShifts.entries()).map(([id, meta]) => [id, { ...meta }])),
    warnings: [...state.warnings],
  };
}

function workingTasksArray(working: Map<string, WorkingTask>): LoadTask[] {
  return Array.from(working.values()).map((w) => ({
    ...w.input,
    dtstart_at: w.startIso,
    due_at: w.dueIso,
  }));
}

function newPlanningState(tasks: LoadTask[], events: LoadEvent[] = []): PlanningState {
  return {
    original: workingFromTasks(tasks),
    working: workingFromTasks(tasks),
    meta: new Map(),
    eventOriginal: events,
    eventShifts: new Map(),
    warnings: [],
  };
}

export function eventMasterId(event: Pick<LoadEvent, 'id' | 'seriesId'>): string {
  return event.seriesId ?? event.id;
}

function eventMasterStart(event: LoadEvent): string {
  return event.seriesStart ?? event.start;
}

function eventMasterEnd(event: LoadEvent): string | null {
  if (event.seriesId) return event.seriesEnd ?? null;
  if (event.storedEnd !== undefined) return event.storedEnd ?? null;
  return event.end ?? null;
}

function eventsWithShifts(original: LoadEvent[], shifts: Map<string, EventShiftMeta>): LoadEvent[] {
  if (shifts.size === 0) return original;
  return original.map((event) => {
    const shift = shifts.get(eventMasterId(event));
    if (!shift || shift.delta === 0) return event;
    return {
      ...event,
      start: shiftIsoDays(event.start, shift.delta),
      end: event.end ? shiftIsoDays(event.end, shift.delta) : event.end,
    };
  });
}

/** Events (appointment/key dates) that occupy `day`, including multi-day all-day spans. */
function eventOccursOnDay(event: LoadEvent, day: string): boolean {
  if (event.eventKind === 'log') return false;
  const startDay = localDayOf(event.start);
  if (!startDay) return false;
  if (event.allDay) {
    const endDay = event.end ? localDayOf(event.end) ?? startDay : startDay;
    const lastDay = endDay >= startDay ? endDay : startDay;
    return day >= startDay && day <= lastDay;
  }
  return startDay === day;
}

function uniqueEventsForDays(events: LoadEvent[], daySet: Set<string>): LoadEvent[] {
  const seen = new Set<string>();
  const out: LoadEvent[] = [];
  for (const event of events) {
    if (event.eventKind === 'log') continue;
    if (seen.has(eventMasterId(event))) continue;
    if (Array.from(daySet).some((day) => eventOccursOnDay(event, day))) {
      seen.add(eventMasterId(event));
      out.push(event);
    }
  }
  return out;
}

function shiftEventSeries(
  state: PlanningState,
  event: LoadEvent,
  delta: number,
  reason: LoadEventMove['reason'],
): void {
  if (!Number.isFinite(delta) || delta === 0) {
    state.eventShifts.delete(eventMasterId(event));
    return;
  }
  const fromDay = localDayOf(event.start);
  if (!fromDay) return;
  state.eventShifts.set(eventMasterId(event), {
    delta,
    reason,
    anchorOccurrenceId: event.id,
    fromDay,
  });
}

function finalizeEventMoves(state: PlanningState): LoadEventMove[] {
  const moves: LoadEventMove[] = [];
  for (const [eventId, meta] of state.eventShifts) {
    if (meta.delta === 0) continue;
    const rep = state.eventOriginal.find((event) => eventMasterId(event) === eventId);
    if (!rep) continue;
    const fromStart = eventMasterStart(rep);
    const fromEnd = eventMasterEnd(rep);
    moves.push({
      eventId,
      occurrenceId: meta.anchorOccurrenceId,
      title: rep.title,
      fromStart,
      fromEnd,
      toStart: shiftIsoDays(fromStart, meta.delta),
      toEnd: fromEnd ? shiftIsoDays(fromEnd, meta.delta) : null,
      shiftDays: meta.delta,
      fromDay: meta.fromDay,
      toDay: addDaysToDay(meta.fromDay, meta.delta),
      allDay: rep.allDay ?? false,
      recurring: Boolean(rep.seriesId || rep.recurrence),
      reason: meta.reason,
    });
  }
  return moves.sort((a, b) =>
    a.fromDay.localeCompare(b.fromDay) || a.title.localeCompare(b.title) || a.eventId.localeCompare(b.eventId),
  );
}

function isoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Same precedence check as `dependencyScheduleWarnings`: dependent must not start before / end at-or-before the prerequisite finishes. */
function hasPrecedenceConflict(
  dependent: Pick<WorkingTask, 'startIso' | 'dueIso'>,
  prerequisiteFinishIso: string,
): boolean {
  const finish = isoMs(prerequisiteFinishIso);
  if (finish === null) return false;
  const start = isoMs(dependent.startIso);
  const due = isoMs(dependent.dueIso);
  return (start !== null && start < finish) || (due !== null && due <= finish);
}

function minimalForwardShift(
  dependent: Pick<WorkingTask, 'startIso' | 'dueIso'>,
  prerequisiteFinishIso: string,
): number {
  for (let delta = 1; delta <= 1000; delta++) {
    const shifted = {
      startIso: dependent.startIso ? shiftIsoDays(dependent.startIso, delta) : null,
      dueIso: dependent.dueIso ? shiftIsoDays(dependent.dueIso, delta) : null,
    };
    if (!hasPrecedenceConflict(shifted, prerequisiteFinishIso)) return delta;
  }
  return 0;
}

function applyDateShift(working: Map<string, WorkingTask>, taskId: string, days: number): boolean {
  const w = working.get(taskId);
  if (!w || days === 0) return false;
  if (!w.startIso && !w.dueIso) return false;
  if (w.startIso) w.startIso = shiftIsoDays(w.startIso, days);
  if (w.dueIso) w.dueIso = shiftIsoDays(w.dueIso, days);
  return true;
}

/**
 * Shift a task and cascade active hard dependents that would now start/end
 * before the moved task finishes. Soft edges and closed/archived dependents
 * are not moved.
 */
function shiftWithCascade(
  state: PlanningState,
  taskId: string,
  days: number,
  meta: MoveMeta,
  dependencies: TaskDependency[],
): void {
  if (!applyDateShift(state.working, taskId, days)) return;
  const existing = state.meta.get(taskId);
  if (!existing || meta.reason !== 'dependency') {
    if (!existing || existing.reason === 'dependency') state.meta.set(taskId, meta);
  }

  const queue = [taskId];
  const queued = new Set(queue);
  let guard = 0;
  const maxSteps = Math.max(20, dependencies.length * 4 + 10);
  while (queue.length > 0) {
    if (guard++ > maxSteps) {
      state.warnings.push('Dependency cascade stopped early (possible cycle in dependency data).');
      break;
    }
    const prereqId = queue.shift() as string;
    const prereq = state.working.get(prereqId);
    if (!prereq || !isOpenLoadTask(prereq.input)) continue;
    const prereqFinish = prereq.dueIso ?? prereq.startIso;
    if (!prereqFinish) continue;

    for (const edge of dependencies) {
      if (!edge || edge.waived_at) continue;
      if (edge.depends_on_task_id !== prereqId) continue;
      if (edge.kind !== 'hard') continue;
      const dependent = state.working.get(edge.task_id);
      if (!dependent || !isOpenLoadTask(dependent.input)) continue;
      if (!dependent.startIso && !dependent.dueIso) continue;
      if (!hasPrecedenceConflict(dependent, prereqFinish)) continue;

      const delta = minimalForwardShift(dependent, prereqFinish);
      if (delta <= 0) {
        state.warnings.push(`Could not schedule dependent “${dependent.input.title}” after “${prereq.input.title}”.`);
        continue;
      }
      applyDateShift(state.working, edge.task_id, delta);
      if (!state.meta.has(edge.task_id)) {
        state.meta.set(edge.task_id, { reason: 'dependency', causedByTaskId: prereqId });
      }
      if (!queued.has(edge.task_id)) {
        queued.add(edge.task_id);
        queue.push(edge.task_id);
      }
    }
  }
}

function finalizeMoves(state: PlanningState): LoadMove[] {
  const moves: LoadMove[] = [];
  for (const [taskId, meta] of state.meta) {
    const from = state.original.get(taskId);
    const to = state.working.get(taskId);
    if (!from || !to) continue;
    const fromDay = localDayOf(from.dueIso) ?? localDayOf(from.startIso);
    const toDay = localDayOf(to.dueIso) ?? localDayOf(to.startIso);
    if (!fromDay || !toDay) continue;
    if (from.startIso === to.startIso && from.dueIso === to.dueIso) continue;
    moves.push({
      taskId,
      title: from.input.title,
      fromStart: from.startIso,
      fromDue: from.dueIso,
      toStart: to.startIso,
      toDue: to.dueIso,
      shiftDays: dayDiff(fromDay, toDay),
      fromDay,
      toDay,
      reason: meta.reason,
      causedByTaskId: meta.causedByTaskId,
      causedByTitle: meta.causedByTaskId ? state.original.get(meta.causedByTaskId)?.input.title : undefined,
    });
  }
  return moves.sort((a, b) => a.fromDay.localeCompare(b.fromDay) || a.title.localeCompare(b.title) || a.taskId.localeCompare(b.taskId));
}

function addPostMoveWarnings(state: PlanningState, ctx: LoadPlanContext): void {
  const horizon = new Set(ctx.days);
  const movedIds = new Set(state.meta.keys());
  for (const move of finalizeMoves(state)) {
    if (move.toDay && !horizon.has(move.toDay)) {
      state.warnings.push(`“${move.title}” moves beyond the horizon (to ${move.toDay}).`);
    }
  }
  for (const move of finalizeEventMoves(state)) {
    if (move.toDay && !horizon.has(move.toDay)) {
      state.warnings.push(`“${move.title}” moves beyond the horizon (to ${move.toDay}).`);
    }
    if (move.recurring) {
      state.warnings.push(`“${move.title}” repeats — rescheduling it shifts the whole series.`);
    }
  }
  for (const edge of ctx.dependencies) {
    if (!edge || edge.waived_at || edge.kind !== 'soft') continue;
    if (!movedIds.has(edge.task_id) && !movedIds.has(edge.depends_on_task_id)) continue;
    const dependent = state.working.get(edge.task_id);
    const prerequisite = state.working.get(edge.depends_on_task_id);
    if (!dependent || !prerequisite) continue;
    if (!isOpenLoadTask(dependent.input) || !isOpenLoadTask(prerequisite.input)) continue;
    const finish = prerequisite.dueIso ?? prerequisite.startIso;
    if (!finish) continue;
    if (hasPrecedenceConflict(dependent, finish)) {
      state.warnings.push(
        `Soft dependency “${dependent.input.title}” waits on “${prerequisite.input.title}” — soft edges are advisory and were not cascaded.`,
      );
    }
  }
}

function dedupeWarnings(warnings: string[]): string[] {
  return Array.from(new Set(warnings));
}

function remainingLoadBreakdown(load: DayLoad): string {
  const inProcessDue = load.tasks.filter((entry) => entry.dueToday && isOngoingLoadTask(entry.task)).length;
  const parts: string[] = [];
  if (load.counts.events > 0) parts.push(`${load.counts.events} event(s)`);
  if (load.counts.ongoing > 0) parts.push(`${load.counts.ongoing} ongoing task(s)`);
  if (inProcessDue > 0) parts.push(`${inProcessDue} in-process task(s) due that day`);
  if (parts.length === 0) parts.push('remaining tasks could not be moved');
  return parts.join(', ');
}

/**
 * Ensure moved tasks still satisfy hard prerequisites after manual overrides
 * (for example when a dependent is dragged earlier than its prerequisite).
 */
function enforceMovedTaskPrecedence(state: PlanningState, dependencies: TaskDependency[]): void {
  let changed = true;
  let guard = 0;
  const maxSteps = Math.max(40, dependencies.length * 4 + 20);
  while (changed) {
    changed = false;
    if (guard++ > maxSteps) {
      state.warnings.push('Dependency cascade stopped early (possible cycle in dependency data).');
      break;
    }
    for (const edge of dependencies) {
      if (!edge || edge.waived_at || edge.kind !== 'hard') continue;
      if (!state.meta.has(edge.task_id) && !state.meta.has(edge.depends_on_task_id)) continue;
      const prerequisite = state.working.get(edge.depends_on_task_id);
      const dependent = state.working.get(edge.task_id);
      if (!prerequisite || !dependent) continue;
      if (!isOpenLoadTask(prerequisite.input) || !isOpenLoadTask(dependent.input)) continue;
      const finish = prerequisite.dueIso ?? prerequisite.startIso;
      if (!finish || !hasPrecedenceConflict(dependent, finish)) continue;
      const delta = minimalForwardShift(dependent, finish);
      if (delta <= 0) {
        state.warnings.push(`Could not schedule dependent “${dependent.input.title}” after “${prerequisite.input.title}”.`);
        continue;
      }
      applyDateShift(state.working, edge.task_id, delta);
      state.meta.set(edge.task_id, { reason: 'dependency', causedByTaskId: edge.depends_on_task_id });
      changed = true;
    }
  }
}

/**
 * Push open tasks that start or are due on `fromDays` later by `shiftDays`.
 * Hard dependents are cascaded automatically; nothing is applied to storage.
 */
export function planPushDays(
  ctx: LoadPlanContext,
  fromDays: string[],
  shiftDays: number,
): LoadPlan {
  if (!Number.isFinite(shiftDays) || shiftDays <= 0) {
    return { action: 'push', fromDays, moves: [], eventMoves: [], warnings: ['Choose a positive number of days to push.'] };
  }
  const state = newPlanningState(ctx.tasks, ctx.events ?? []);
  const fromSet = new Set(fromDays);
  const directIds: string[] = [];
  for (const [taskId, w] of state.working) {
    if (!isOpenLoadTask(w.input)) continue;
    const startDay = localDayOf(w.startIso);
    const dueDay = localDayOf(w.dueIso);
    const startsIn = Boolean(startDay && fromSet.has(startDay));
    const dueIn = Boolean(dueDay && fromSet.has(dueDay));
    if (!startsIn && !dueIn) continue;
    directIds.push(taskId);
  }
  for (const taskId of directIds) {
    // A dependency cascade may already have moved this task further than the
    // direct shift would; never shift it a second time.
    if (state.meta.has(taskId)) continue;
    shiftWithCascade(state, taskId, shiftDays, { reason: 'push' }, ctx.dependencies);
  }
  const eventCandidates = uniqueEventsForDays(state.eventOriginal, fromSet);
  for (const event of eventCandidates) {
    shiftEventSeries(state, event, shiftDays, 'push');
  }
  if (directIds.length === 0 && eventCandidates.length === 0) {
    state.warnings.push('No movable open tasks or calendar events start or are due on the selected day(s) (ongoing tasks stay put).');
  }
  addPostMoveWarnings(state, ctx);
  const thresholds = ctx.thresholds ?? DEFAULT_LOAD_THRESHOLDS;
  const afterLoads = computeDayLoads({
    days: ctx.days,
    tasks: workingTasksArray(state.working),
    events: eventsWithShifts(state.eventOriginal, state.eventShifts),
    dependencies: ctx.dependencies,
    thresholds,
  });
  for (const day of fromDays) {
    const after = afterLoads.find((load) => load.day === day);
    if (after && after.score >= thresholds.busy) {
      state.warnings.push(`${day} still has load ${after.score} (busy threshold ${thresholds.busy}) — ongoing tasks, dependencies or horizon limits remain.`);
    }
  }
  return {
    action: 'push',
    fromDays,
    moves: finalizeMoves(state),
    eventMoves: finalizeEventMoves(state),
    warnings: dedupeWarnings(state.warnings),
  };
}

/** Push all tasks on `day` to the next calm day within the horizon (if any). */
export function planPushToNextCalmDay(ctx: LoadPlanContext, day: string): LoadPlan {
  const loadCtx = { ...ctx, thresholds: ctx.thresholds ?? DEFAULT_LOAD_THRESHOLDS };
  const loads = computeDayLoads({
    days: ctx.days,
    tasks: ctx.tasks,
    events: ctx.events,
    dependencies: ctx.dependencies,
    thresholds: loadCtx.thresholds,
  });
  const target = findNextCalmDay(loads, day, loadCtx.thresholds);
  if (!target) {
    return {
      action: 'push',
      fromDays: [day],
      moves: [],
      eventMoves: [],
      warnings: ['No calmer day was found later within the horizon.'],
    };
  }
  const delta = dayDiff(day, target);
  return { ...planPushDays(ctx, [day], delta), fromDays: [day] };
}

function candidateKeepOrder(
  aId: string,
  bId: string,
  state: PlanningState,
  dependencies: TaskDependency[],
): number {
  const a = state.original.get(aId);
  const b = state.original.get(bId);
  if (!a || !b) return 0;
  const blocks = (id: string) => {
    let count = 0;
    for (const edge of dependencies) {
      if (edge.waived_at || edge.depends_on_task_id !== id) continue;
      const dep = state.original.get(edge.task_id);
      if (dep && isOpenLoadTask(dep.input)) count++;
    }
    return count;
  };
  return (
    blocks(bId) - blocks(aId)
    || priorityRank(a.input.priority) - priorityRank(b.input.priority)
    || a.input.title.localeCompare(b.input.title)
    || aId.localeCompare(bId)
  );
}

/**
 * Split a cluttered day by moving anchored open tasks and calendar events
 * (appointments / key dates) to later days until the source day is at or
 * below `capacity` (default: busy threshold). Hard dependents cascade;
 * ongoing in-process spans stay put.
 */
export function planSplitDay(
  ctx: LoadPlanContext,
  day: string,
  opts: { capacity?: number } = {},
): LoadPlan {
  const thresholds = ctx.thresholds ?? DEFAULT_LOAD_THRESHOLDS;
  const capacity = Math.max(1, opts.capacity ?? thresholds.busy);
  const state = newPlanningState(ctx.tasks, ctx.events ?? []);

  const loadsFor = (planning: PlanningState) =>
    computeDayLoads({
      days: ctx.days,
      tasks: workingTasksArray(planning.working),
      events: eventsWithShifts(planning.eventOriginal, planning.eventShifts),
      dependencies: ctx.dependencies,
      thresholds,
    });

  let loads = loadsFor(state);
  const source = loads.find((load) => load.day === day);
  if (!source) {
    return { action: 'split', fromDays: [day], moves: [], eventMoves: [], warnings: [`${day} is outside the horizon.`] };
  }
  if (source.score <= capacity) {
    return {
      action: 'split',
      fromDays: [day],
      moves: [],
      eventMoves: [],
      warnings: [`${day} is already within capacity (score ${source.score} ≤ ${capacity}).`],
    };
  }

  const candidateIds = Array.from(state.working.entries())
    .filter(([, w]) => isOpenLoadTask(w.input))
    .filter(([, w]) => {
      const startDay = localDayOf(w.startIso);
      const dueDay = localDayOf(w.dueIso);
      if (startDay === day) return true;
      if (dueDay === day) {
        // An IN-PROCESS task that started earlier stays ongoing on this day
        // even after its due date moves later, so shifting it cannot reduce
        // this day's load.
        return !(isOngoingLoadTask(w.input) && startDay !== null && startDay < day);
      }
      return false;
    })
    .map(([id]) => id);
  const eventCandidates = uniqueEventsForDays(state.eventOriginal, new Set([day]));
  if (candidateIds.length === 0 && eventCandidates.length === 0) {
    return {
      action: 'split',
      fromDays: [day],
      moves: [],
      eventMoves: [],
      warnings: [`No movable tasks start or are due on ${day} and no calendar events are on ${day} (ongoing tasks keep the load).`],
    };
  }

  // Keep prerequisites/high-priority tasks; move lower-priority leaves first.
  candidateIds.sort((a, b) => {
    const keep = candidateKeepOrder(a, b, state, ctx.dependencies);
    return keep;
  });
  const moveOrder = [...candidateIds].reverse();

  const afterDays = ctx.days.filter((d) => d > day);
  let unfitted = 0;
  for (const candidateId of moveOrder) {
    const currentSource = loads.find((load) => load.day === day);
    if (!currentSource || currentSource.score <= capacity) break;
    // Skip if an earlier cascade already moved this task off the day or it no longer contributes.
    if (state.meta.has(candidateId)) continue;
    const workingCandidate = state.working.get(candidateId);
    if (!workingCandidate) continue;
    const candidateStart = localDayOf(workingCandidate.startIso);
    const candidateDue = localDayOf(workingCandidate.dueIso);
    const onSource = candidateStart === day || candidateDue === day;
    if (!onSource) continue;

    let accepted: { nextState: PlanningState; nextLoads: DayLoad[] } | null = null;
    for (const targetDay of afterDays) {
      const targetBefore = loads.find((load) => load.day === targetDay);
      if (!targetBefore || targetBefore.score >= capacity) continue;
      const delta = dayDiff(day, targetDay);
      if (delta <= 0) continue;
      const trial = cloneState(state);
      shiftWithCascade(trial, candidateId, delta, { reason: 'split' }, ctx.dependencies);
      const trialLoads = loadsFor(trial);
      const trialSource = trialLoads.find((load) => load.day === day);
      const trialTarget = trialLoads.find((load) => load.day === targetDay);
      if (!trialSource || !trialTarget) continue;
      if (trialSource.score >= currentSource.score) continue;
      if (trialTarget.score > capacity) continue;
      accepted = { nextState: trial, nextLoads: trialLoads };
      break;
    }
    if (!accepted) {
      unfitted++;
      continue;
    }
    state.working = accepted.nextState.working;
    state.meta = accepted.nextState.meta;
    state.eventShifts = accepted.nextState.eventShifts;
    state.warnings = accepted.nextState.warnings;
    loads = accepted.nextLoads;
  }

  for (const event of eventCandidates) {
    const currentSource = loads.find((load) => load.day === day);
    if (!currentSource || currentSource.score <= capacity) break;
    if (state.eventShifts.has(eventMasterId(event))) continue;
    let accepted: { nextState: PlanningState; nextLoads: DayLoad[] } | null = null;
    for (const targetDay of afterDays) {
      const targetBefore = loads.find((load) => load.day === targetDay);
      if (!targetBefore || targetBefore.score >= capacity) continue;
      const delta = dayDiff(day, targetDay);
      if (delta <= 0) continue;
      const trial = cloneState(state);
      shiftEventSeries(trial, event, delta, 'split');
      const trialLoads = loadsFor(trial);
      const trialSource = trialLoads.find((load) => load.day === day);
      const trialTarget = trialLoads.find((load) => load.day === targetDay);
      if (!trialSource || !trialTarget) continue;
      if (trialSource.score >= currentSource.score) continue;
      if (trialTarget.score > capacity) continue;
      accepted = { nextState: trial, nextLoads: trialLoads };
      break;
    }
    if (!accepted) {
      unfitted++;
      continue;
    }
    state.working = accepted.nextState.working;
    state.meta = accepted.nextState.meta;
    state.eventShifts = accepted.nextState.eventShifts;
    state.warnings = accepted.nextState.warnings;
    loads = accepted.nextLoads;
  }

  if (unfitted > 0) {
    state.warnings.push(
      `${unfitted} movable item(s) could not fit within the ${ctx.days.length}-day horizon (capacity ${capacity} per day) — try a longer horizon or later calm days.`,
    );
  }
  const finalSource = loads.find((load) => load.day === day);
  if (finalSource && finalSource.score > capacity) {
    state.warnings.push(
      `${day} still has load ${finalSource.score} (capacity ${capacity}): ${remainingLoadBreakdown(finalSource)}.`,
    );
  }
  addPostMoveWarnings(state, ctx);
  return {
    action: 'split',
    fromDays: [day],
    moves: finalizeMoves(state),
    eventMoves: finalizeEventMoves(state),
    warnings: dedupeWarnings(state.warnings),
  };
}

/**
 * Recompute a plan with manual target-day overrides. A `null` target removes
 * that suggested move; setting a move back to its original day also skips it.
 * Dependencies are re-cascaded after task overrides, and events can be moved
 * earlier or later. Preview warnings are regenerated for the edited plan.
 */
export function planWithOverrides(
  ctx: LoadPlanContext,
  base: LoadPlan,
  overrides: {
    taskTargets?: Record<string, string | null>;
    eventTargets?: Record<string, string | null>;
  } = {},
): LoadPlan {
  const thresholds = ctx.thresholds ?? DEFAULT_LOAD_THRESHOLDS;
  const capacity = thresholds.busy;
  const state = newPlanningState(ctx.tasks, ctx.events ?? []);
  const taskTargets = overrides.taskTargets ?? {};
  const eventTargets = overrides.eventTargets ?? {};

  for (const move of base.moves) {
    const hasOverride = Object.prototype.hasOwnProperty.call(taskTargets, move.taskId);
    if (move.reason === 'dependency' && !hasOverride) continue;
    const targetDay = hasOverride ? taskTargets[move.taskId] : move.toDay;
    if (!targetDay || targetDay === move.fromDay) continue;
    const delta = dayDiff(move.fromDay, targetDay);
    if (delta === 0) continue;
    if (!applyDateShift(state.working, move.taskId, delta)) continue;
    state.meta.set(move.taskId, { reason: move.reason === 'split' ? 'split' : 'push' });
  }
  enforceMovedTaskPrecedence(state, ctx.dependencies);

  for (const move of base.eventMoves) {
    const hasOverride = Object.prototype.hasOwnProperty.call(eventTargets, move.eventId);
    const targetDay = hasOverride ? eventTargets[move.eventId] : move.toDay;
    if (!targetDay || targetDay === move.fromDay) continue;
    const delta = dayDiff(move.fromDay, targetDay);
    if (delta === 0) continue;
    const event = state.eventOriginal.find((entry) => entry.id === move.occurrenceId)
      ?? state.eventOriginal.find((entry) => eventMasterId(entry) === move.eventId);
    if (!event) continue;
    shiftEventSeries(state, event, delta, move.reason === 'manual' ? 'manual' : move.reason);
  }

  const finalMoves = finalizeMoves(state);
  const finalEventMoves = finalizeEventMoves(state);
  const finalLoads = computeDayLoads({
    days: ctx.days,
    tasks: workingTasksArray(state.working),
    events: eventsWithShifts(state.eventOriginal, state.eventShifts),
    dependencies: ctx.dependencies,
    thresholds,
  });
  addPostMoveWarnings(state, ctx);
  for (const day of base.fromDays) {
    const load = finalLoads.find((entry) => entry.day === day);
    if (!load) continue;
    const over = base.action === 'split' ? load.score > capacity : load.score >= thresholds.busy;
    if (over) {
      state.warnings.push(
        `${day} still has load ${load.score} (capacity ${capacity}): ${remainingLoadBreakdown(load)}.`,
      );
    }
  }
  const targetDays = new Set([
    ...finalMoves.map((move) => move.toDay),
    ...finalEventMoves.map((move) => move.toDay),
  ]);
  for (const targetDay of targetDays) {
    if (base.fromDays.includes(targetDay)) continue;
    const load = finalLoads.find((entry) => entry.day === targetDay);
    if (load && load.score > capacity) {
      state.warnings.push(`${targetDay} has load ${load.score} after the override (capacity ${capacity}).`);
    }
  }
  if (finalMoves.length === 0 && finalEventMoves.length === 0) {
    state.warnings.push('No moves remain — nothing will change until a target day is set.');
  }
  return {
    action: base.action,
    fromDays: base.fromDays,
    moves: finalMoves,
    eventMoves: finalEventMoves,
    warnings: dedupeWarnings(state.warnings),
  };
}

/** Apply plan event date patches to an expanded event list for preview/local state. */
export function applyEventMovesToEvents<T extends LoadEvent>(events: T[], moves: LoadEventMove[]): T[] {
  if (moves.length === 0) return events;
  const byId = new Map(moves.map((move) => [move.eventId, move]));
  return events.map((event) => {
    const move = byId.get(eventMasterId(event));
    if (!move) return event;
    return {
      ...event,
      start: shiftIsoDays(event.start, move.shiftDays),
      end: event.end ? shiftIsoDays(event.end, move.shiftDays) : event.end,
    };
  });
}

/** Apply plan date patches to a task list for preview or local state (no storage writes). */
export function applyMovesToTasks<T extends LoadTask>(tasks: T[], moves: LoadMove[]): T[] {
  if (moves.length === 0) return tasks;
  const byId = new Map(moves.map((move) => [move.taskId, move]));
  return tasks.map((task) => {
    const move = byId.get(task.id);
    if (!move) return task;
    return { ...task, dtstart_at: move.toStart, due_at: move.toDue };
  });
}
