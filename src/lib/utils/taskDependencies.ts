/**
 * Task precedence dependencies (CST) and their RFC 9253 / RFC 5545 projection.
 *
 * Three relationships stay distinct:
 * - decomposition / part-of: `tasks.parent_id` (VTODO RELATED-TO;RELTYPE=PARENT)
 * - alignment to a bigger goal: `goal_tasks` (CST-only many-to-many)
 * - precedence / waiting-for: `task_dependencies` (this module)
 *
 * An edge means `task_id` (the blocked/dependent task) depends on
 * `depends_on_task_id` (the prerequisite). Only a successful, non-archived
 * `COMPLETED` prerequisite satisfies a hard dependency. A failed/cancelled or
 * archived prerequisite does not silently satisfy it; the owner can explicitly
 * waive or unlink the edge.
 *
 * iCalendar export follows RFC 9253:
 * - DEPENDS-ON: the containing (blocked) component depends on the referenced
 *   prerequisite, so it is written on the dependent task.
 * - FINISHTOSTART: temporal relations are carried by the predecessor pointing
 *   at the successor, so hard dependencies also appear on the prerequisite
 *   (Task-A) as RELATED-TO;RELTYPE=FINISHTOSTART:<Task-B UID>.
 */

export type TaskDependencyKind = 'hard' | 'soft';

export type TaskDependency = {
  id: string;
  user_id?: string;
  /** Dependent / blocked task. */
  task_id: string;
  /** Prerequisite task. */
  depends_on_task_id: string;
  kind: TaskDependencyKind;
  note?: string | null;
  waived_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type DependencyTask = {
  id: string;
  uid?: string | null;
  title: string;
  status: string;
  archived_at?: string | null;
  due_at?: string | null;
  dtstart_at?: string | null;
};

export type PrerequisiteState = 'satisfied' | 'waiting' | 'failed' | 'unavailable' | 'waived';

export type DependencyEdgeState = {
  edge: TaskDependency;
  prerequisite: DependencyTask | null;
  state: PrerequisiteState;
  /** Not waived. */
  active: boolean;
  /** Active hard edge whose prerequisite is not successfully completed. */
  blocking: boolean;
};

export function isTaskDependencyKind(value: unknown): value is TaskDependencyKind {
  return value === 'hard' || value === 'soft';
}

/** Normalize loosely typed Supabase rows. */
export function dependencyFromRow(row: Record<string, unknown>): TaskDependency {
  return {
    id: String(row.id),
    user_id: typeof row.user_id === 'string' ? row.user_id : undefined,
    task_id: String(row.task_id),
    depends_on_task_id: String(row.depends_on_task_id),
    kind: isTaskDependencyKind(row.kind) ? row.kind : 'hard',
    note: typeof row.note === 'string' ? row.note : null,
    waived_at: typeof row.waived_at === 'string' ? row.waived_at : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

/**
 * Prerequisite satisfaction:
 * - archived/missing never satisfies, even if an old status says COMPLETED;
 * - only COMPLETED satisfies; CANCELLED is failed; anything else is waiting.
 */
export function dependencyEdgeState(
  edge: TaskDependency,
  tasksById: ReadonlyMap<string, DependencyTask>,
): DependencyEdgeState {
  const prerequisite = tasksById.get(edge.depends_on_task_id) ?? null;
  const active = !edge.waived_at;
  if (!active) {
    return { edge, prerequisite, state: 'waived', active, blocking: false };
  }
  let state: PrerequisiteState;
  if (!prerequisite || prerequisite.archived_at) state = 'unavailable';
  else if (prerequisite.status === 'COMPLETED') state = 'satisfied';
  else if (prerequisite.status === 'CANCELLED') state = 'failed';
  else state = 'waiting';
  const blocking = edge.kind === 'hard' && state !== 'satisfied';
  return { edge, prerequisite, state, active, blocking };
}

export function isOpenDependencyTask(task: Pick<DependencyTask, 'status'>): boolean {
  return task.status !== 'COMPLETED' && task.status !== 'CANCELLED';
}

export type TaskDependencySummary = {
  open: boolean;
  ready: boolean;
  blocked: boolean;
  /** Incoming edges (this task depends on something). */
  incoming: DependencyEdgeState[];
  /** Active incoming hard edges that are not satisfied yet. */
  blocking: DependencyEdgeState[];
  /** Active outgoing edges (other tasks depend on this task). */
  blocks: TaskDependency[];
};

export function taskDependencySummary(
  task: DependencyTask,
  edges: TaskDependency[],
  tasksById: ReadonlyMap<string, DependencyTask>,
): TaskDependencySummary {
  const incoming = edges
    .filter((edge) => edge.task_id === task.id)
    .map((edge) => dependencyEdgeState(edge, tasksById));
  const blocking = incoming.filter((entry) => entry.blocking);
  const open = isOpenDependencyTask(task);
  return {
    open,
    ready: open && blocking.length === 0,
    blocked: open && blocking.length > 0,
    incoming,
    blocking,
    blocks: edges.filter((edge) => edge.depends_on_task_id === task.id && !edge.waived_at),
  };
}

export function isTaskBlocked(
  task: DependencyTask,
  edges: TaskDependency[],
  tasksById: ReadonlyMap<string, DependencyTask>,
): boolean {
  return taskDependencySummary(task, edges, tasksById).blocked;
}

export function isTaskReady(
  task: DependencyTask,
  edges: TaskDependency[],
  tasksById: ReadonlyMap<string, DependencyTask>,
): boolean {
  return taskDependencySummary(task, edges, tasksById).ready;
}

/**
 * True if inserting/keeping `taskId` -> `dependsOnTaskId` (taskId depends on
 * dependsOnTaskId) would close a cycle. Self-dependency counts as a cycle.
 */
export function createsDependencyCycle(
  taskId: string,
  dependsOnTaskId: string,
  edges: Pick<TaskDependency, 'task_id' | 'depends_on_task_id'>[],
): boolean {
  if (taskId === dependsOnTaskId) return true;
  const next = new Map<string, string[]>();
  for (const edge of edges) {
    const list = next.get(edge.task_id);
    if (list) list.push(edge.depends_on_task_id);
    else next.set(edge.task_id, [edge.depends_on_task_id]);
  }
  const stack = [dependsOnTaskId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === taskId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const target of next.get(current) ?? []) stack.push(target);
  }
  return false;
}

export type TaskIcsRelationType = 'DEPENDS-ON' | 'FINISHTOSTART';
export type TaskIcsRelation = { reltype: TaskIcsRelationType; uid: string };
export type ParsedRelatedTo = { reltype: TaskIcsRelationType; uid: string };

/**
 * RFC 9253 relations to emit on a VTODO for this task:
 * - blocked task: RELATED-TO;RELTYPE=DEPENDS-ON:<prerequisite UID>
 * - prerequisite of a hard dependency: RELATED-TO;RELTYPE=FINISHTOSTART:<blocked UID>
 *
 * The two directions are intentionally different per RFC 9253 section 4/5/9.1.
 * Waived edges are internal audit metadata and are not exported as active
 * dependencies.
 */
export function taskIcsRelations(
  taskId: string,
  edges: TaskDependency[],
  uidByTaskId: ReadonlyMap<string, string>,
): TaskIcsRelation[] {
  const out: TaskIcsRelation[] = [];
  const seen = new Set<string>();
  const add = (reltype: TaskIcsRelationType, uid: string) => {
    const key = `${reltype}|${uid}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ reltype, uid });
  };
  for (const edge of edges) {
    if (edge.waived_at) continue;
    if (edge.task_id === taskId) {
      const uid = uidByTaskId.get(edge.depends_on_task_id);
      if (uid) add('DEPENDS-ON', uid);
    }
    if (edge.depends_on_task_id === taskId && edge.kind === 'hard') {
      const uid = uidByTaskId.get(edge.task_id);
      if (uid) add('FINISHTOSTART', uid);
    }
  }
  return out;
}

export type ParsedDependencyTodo = {
  uid: string;
  related?: ParsedRelatedTo[];
};

export type ImportedDependencyEdge = {
  blockedId: string;
  prerequisiteId: string;
  kind: TaskDependencyKind;
};

/**
 * Converts parsed RFC 9253 RELATED-TO relations into CST database edges after
 * UIDs have been resolved to task ids. Both directions are decoded:
 * - DEPENDS-ON on Task-A targeting Task-B: A depends on B (soft unless a
 *   matching FINISHTOSTART also proves hard precedence).
 * - FINISHTOSTART on Task-A targeting Task-B: A is predecessor, B depends on A
 *   (hard).
 */
export function dependencyEdgesFromParsed(
  todos: ParsedDependencyTodo[],
  uidToId: Map<string, string>,
): ImportedDependencyEdge[] {
  const byKey = new Map<string, ImportedDependencyEdge>();
  const add = (blockedId: string, prerequisiteId: string, kind: TaskDependencyKind) => {
    if (!blockedId || !prerequisiteId || blockedId === prerequisiteId) return;
    const key = `${blockedId}|${prerequisiteId}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { blockedId, prerequisiteId, kind });
    } else if (kind === 'hard') {
      existing.kind = 'hard';
    }
  };
  for (const todo of todos) {
    const currentId = uidToId.get(todo.uid);
    if (!currentId) continue;
    for (const relation of todo.related ?? []) {
      const targetId = uidToId.get(relation.uid);
      if (!targetId) continue;
      if (relation.reltype === 'DEPENDS-ON') {
        add(currentId, targetId, 'soft');
      } else if (relation.reltype === 'FINISHTOSTART') {
        add(targetId, currentId, 'hard');
      }
    }
  }
  return Array.from(byKey.values());
}

export type DependencyScheduleWarning = {
  edgeId: string;
  prerequisiteId: string;
  prerequisiteTitle: string;
  state: PrerequisiteState;
  message: string;
  suggestion: string;
  suggestedStart?: string | null;
};

function validIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? value : null;
}

function shortTime(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * Advisory warnings for dependencies discovered/added after the fact. Pure:
 * never mutates dates, statuses, outcomes or history; the UI only shows these
 * as suggestions (reschedule or delegate), and the owner decides explicitly.
 */
export function dependencyScheduleWarnings(
  task: DependencyTask,
  edges: TaskDependency[],
  tasksById: ReadonlyMap<string, DependencyTask>,
): DependencyScheduleWarning[] {
  const warnings: DependencyScheduleWarning[] = [];
  const taskStart = validIso(task.dtstart_at);
  const taskDue = validIso(task.due_at);

  for (const edge of edges) {
    if (edge.task_id !== task.id) continue;
    const entry = dependencyEdgeState(edge, tasksById);
    if (!entry.active) continue;
    if (entry.state === 'satisfied') continue;
    const prerequisite = entry.prerequisite;
    const title = prerequisite?.title ?? 'Missing prerequisite';
    if (entry.state === 'failed') {
      if (edge.kind === 'hard') {
        warnings.push({
          edgeId: edge.id,
          prerequisiteId: edge.depends_on_task_id,
          prerequisiteTitle: title,
          state: entry.state,
          message: `Prerequisite “${title}” failed/cancelled; it does not satisfy this hard dependency.`,
          suggestion: `Waive or unlink the dependency, or restore “${title}”.`,
        });
      }
      continue;
    }
    if (entry.state === 'unavailable') {
      if (edge.kind === 'hard') {
        warnings.push({
          edgeId: edge.id,
          prerequisiteId: edge.depends_on_task_id,
          prerequisiteTitle: title,
          state: entry.state,
          message: `Prerequisite “${title}” is archived or missing; it does not satisfy this hard dependency.`,
          suggestion: `Waive or unlink the dependency, or restore “${title}”.`,
        });
      }
      continue;
    }
    if (entry.state !== 'waiting') continue;

    const prereqDue = validIso(prerequisite?.due_at);
    if (prereqDue) {
      const startConflict = taskStart !== null && taskStart < prereqDue;
      const dueConflict = taskDue !== null && taskDue <= prereqDue;
      const undated = taskStart === null && taskDue === null;
      if (startConflict || dueConflict || undated) {
        const which = startConflict ? 'starts' : dueConflict ? 'is due' : 'is unscheduled';
        warnings.push({
          edgeId: edge.id,
          prerequisiteId: edge.depends_on_task_id,
          prerequisiteTitle: title,
          state: entry.state,
          message: `Prerequisite “${title}” is due ${shortTime(prereqDue)}; this task ${which} before it can finish.`,
          suggestion: `Schedule this task after ${shortTime(prereqDue)} or delegate “${title}” — dates were not changed automatically.`,
          suggestedStart: prereqDue,
        });
      }
    } else if (taskStart || taskDue) {
      warnings.push({
        edgeId: edge.id,
        prerequisiteId: edge.depends_on_task_id,
        prerequisiteTitle: title,
        state: entry.state,
        message: `Prerequisite “${title}” has no due date, so it may not finish before this scheduled task.`,
        suggestion: `Schedule or delegate “${title}” first — dates were not changed automatically.`,
      });
    }
  }
  return warnings;
}
