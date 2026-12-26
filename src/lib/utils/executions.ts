/**
 * Pure helpers for delegated / machine execution time (#33) and the stacked
 * delegation timeline (#35).
 *
 * A task execution is a node in a request/delegation tree:
 * - `parent_execution_id` null = owner-initiated root (own work or direct delegation)
 * - `parent_execution_id` set  = delegated child (origin = 'delegation')
 *
 * Durations are always derived from `started_at` / `ended_at` (or `now` while
 * running). Totals keep summed durations (work performed; parallel runs add up)
 * separate from wall-clock union (time occupied), and keep own time separate
 * from delegated/machine time.
 */

export type ExecutionActorType = 'self' | 'machine' | 'person';
export type ExecutionOrigin = 'external_request' | 'internal' | 'delegation';
export type ExecutionStatus = 'running' | 'completed' | 'failed' | 'cancelled';
export type ExecutionSource = 'manual' | 'api' | 'cli';

export type ExecutionLike = {
  id: string;
  user_id?: string;
  task_id: string;
  parent_execution_id: string | null;
  origin: ExecutionOrigin;
  actor_type: ExecutionActorType;
  actor_label: string | null;
  started_at: string;
  ended_at: string | null;
  status: ExecutionStatus;
  source: ExecutionSource;
  external_id?: string | null;
  note?: string | null;
  created_at?: string;
  updated_at?: string;
};

export const EXECUTION_ACTOR_TYPES: { value: ExecutionActorType; label: string }[] = [
  { value: 'self', label: 'Me (own time)' },
  { value: 'machine', label: 'Machine' },
  { value: 'person', label: 'Person' },
];

export const EXECUTION_ORIGINS: { value: ExecutionOrigin; label: string }[] = [
  { value: 'internal', label: 'Self-initiated' },
  { value: 'external_request', label: 'Requested by someone above me' },
  { value: 'delegation', label: 'Delegated from parent run' },
];

export const EXECUTION_STATUSES: { value: ExecutionStatus; label: string }[] = [
  { value: 'running', label: 'Running' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const EXECUTION_TERMINAL_STATUSES: ExecutionStatus[] = ['completed', 'failed', 'cancelled'];

export const EXECUTION_STATUS_COLORS: Record<ExecutionStatus, string> = {
  running: 'border-blue-500 bg-blue-100 text-blue-900',
  completed: 'border-green-600 bg-green-100 text-green-900',
  failed: 'border-red-600 bg-red-100 text-red-900',
  cancelled: 'border-gray-400 bg-gray-100 text-gray-700',
};

export function isExecutionActorType(v: unknown): v is ExecutionActorType {
  return v === 'self' || v === 'machine' || v === 'person';
}
export function isExecutionOrigin(v: unknown): v is ExecutionOrigin {
  return v === 'external_request' || v === 'internal' || v === 'delegation';
}
export function isExecutionStatus(v: unknown): v is ExecutionStatus {
  return v === 'running' || v === 'completed' || v === 'failed' || v === 'cancelled';
}
export function isExecutionSource(v: unknown): v is ExecutionSource {
  return v === 'manual' || v === 'api' || v === 'cli';
}

/** Allowed origin values for a new execution given its parent (root vs child). */
export function originForNewExecution(parentId: string | null | undefined, requested?: ExecutionOrigin | null): ExecutionOrigin {
  if (parentId) return 'delegation';
  if (requested === 'external_request') return 'external_request';
  return 'internal';
}

function isoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function executionStartMs(e: Pick<ExecutionLike, 'started_at'>): number {
  return isoMs(e.started_at) ?? 0;
}

/** End instant: stored end if terminal, otherwise live `now` for running entries. */
export function executionEndMs(e: Pick<ExecutionLike, 'started_at' | 'ended_at' | 'status'>, now: number = Date.now()): number {
  const start = executionStartMs(e);
  const end = isoMs(e.ended_at);
  if (end !== null) return Math.max(start, end);
  if (e.status === 'running') return Math.max(start, now);
  return start;
}

/** Duration in ms; running entries count up to `now`. Never negative. */
export function executionDurationMs(e: Pick<ExecutionLike, 'started_at' | 'ended_at' | 'status'>, now: number = Date.now()): number {
  return Math.max(0, executionEndMs(e, now) - executionStartMs(e));
}

export type ExecutionSummary = {
  count: number;
  runningCount: number;
  completedCount: number;
  failedCount: number;
  cancelledCount: number;
  runningMs: number;
  /** Own time (actor_type = self). */
  ownMs: number;
  /** Delegated total (machine + person). */
  delegatedMs: number;
  machineMs: number;
  personMs: number;
  /** Sum of all durations (own + delegated). */
  totalMs: number;
  /** Union of all intervals (wall-clock time occupied). */
  wallClockMs: number;
  /** Union of delegated intervals only. */
  delegatedWallClockMs: number;
};

type Interval = { start: number; end: number };

/** Length of the union of intervals (overlaps/adjacency merged). */
export function unionMs(intervals: Interval[]): number {
  const clean = intervals
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (clean.length === 0) return 0;
  let total = 0;
  let curStart = clean[0].start;
  let curEnd = clean[0].end;
  for (let i = 1; i < clean.length; i++) {
    const iv = clean[i];
    if (iv.start <= curEnd) {
      curEnd = Math.max(curEnd, iv.end);
    } else {
      total += curEnd - curStart;
      curStart = iv.start;
      curEnd = iv.end;
    }
  }
  return total + (curEnd - curStart);
}

function intervalOf(e: Pick<ExecutionLike, 'started_at' | 'ended_at' | 'status'>, now: number): Interval {
  return { start: executionStartMs(e), end: executionEndMs(e, now) };
}

/**
 * Task totals. Own time and delegated/machine time stay separate; both summed
 * durations (work performed) and wall-clock union (elapsed occupancy) are
 * returned so overlapping parallel runs are not confused with latency.
 */
export function summarizeExecutions(executions: ExecutionLike[], now: number = Date.now()): ExecutionSummary {
  const summary: ExecutionSummary = {
    count: executions.length,
    runningCount: 0,
    completedCount: 0,
    failedCount: 0,
    cancelledCount: 0,
    runningMs: 0,
    ownMs: 0,
    delegatedMs: 0,
    machineMs: 0,
    personMs: 0,
    totalMs: 0,
    wallClockMs: 0,
    delegatedWallClockMs: 0,
  };
  const all: Interval[] = [];
  const delegated: Interval[] = [];
  for (const e of executions) {
    const duration = executionDurationMs(e, now);
    const interval = intervalOf(e, now);
    all.push(interval);
    summary.totalMs += duration;
    if (e.status === 'running') {
      summary.runningCount += 1;
      summary.runningMs += duration;
    } else if (e.status === 'completed') summary.completedCount += 1;
    else if (e.status === 'failed') summary.failedCount += 1;
    else if (e.status === 'cancelled') summary.cancelledCount += 1;

    if (e.actor_type === 'self') {
      summary.ownMs += duration;
    } else if (e.actor_type === 'person') {
      summary.personMs += duration;
      summary.delegatedMs += duration;
      delegated.push(interval);
    } else {
      summary.machineMs += duration;
      summary.delegatedMs += duration;
      delegated.push(interval);
    }
  }
  summary.wallClockMs = unionMs(all);
  summary.delegatedWallClockMs = unionMs(delegated);
  return summary;
}

/** Human-friendly compact duration: `45s`, `12m`, `2h 14m`, `1d 3h`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (totalHours < 24) return minutes > 0 ? `${totalHours}h ${minutes}m` : `${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

export type ExecutionNode<T extends ExecutionLike = ExecutionLike> = {
  execution: T;
  children: ExecutionNode<T>[];
  depth: number;
};

/**
 * Builds the delegation tree. Roots are entries with no parent (or a missing
 * parent, defensively); siblings sort by start time then id.
 */
export function buildExecutionTree<T extends ExecutionLike>(executions: T[]): ExecutionNode<T>[] {
  const byId = new Map<string, T>();
  for (const e of executions) byId.set(e.id, e);
  const childrenOf = new Map<string, T[]>();
  const roots: T[] = [];
  for (const e of executions) {
    const parentId = e.parent_execution_id;
    if (parentId && parentId !== e.id && byId.has(parentId)) {
      const list = childrenOf.get(parentId);
      if (list) list.push(e);
      else childrenOf.set(parentId, [e]);
    } else {
      roots.push(e);
    }
  }
  const sortSiblings = (a: T, b: T) => executionStartMs(a) - executionStartMs(b) || a.id.localeCompare(b.id);
  roots.sort(sortSiblings);
  const build = (e: T, depth: number): ExecutionNode<T> => {
    const kids = [...(childrenOf.get(e.id) ?? [])].sort(sortSiblings);
    return { execution: e, children: kids.map((k) => build(k, depth + 1)), depth };
  };
  return roots.map((r) => build(r, 0));
}

export function flattenExecutionTree<T extends ExecutionLike>(nodes: ExecutionNode<T>[]): ExecutionNode<T>[] {
  const out: ExecutionNode<T>[] = [];
  const walk = (list: ExecutionNode<T>[]) => {
    for (const node of list) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

/** Ancestor + descendant ids for lineage highlighting. Includes the focus id itself. */
export function executionLineage(executions: Pick<ExecutionLike, 'id' | 'parent_execution_id'>[], focusId: string): Set<string> {
  const out = new Set<string>([focusId]);
  const byId = new Map(executions.map((e) => [e.id, e]));
  if (!byId.has(focusId)) return out;
  // Ancestors
  let cur = byId.get(focusId)?.parent_execution_id ?? null;
  const seen = new Set<string>([focusId]);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.add(cur);
    cur = byId.get(cur)?.parent_execution_id ?? null;
  }
  // Descendants
  const children = new Map<string, string[]>();
  for (const e of executions) {
    if (!e.parent_execution_id) continue;
    const list = children.get(e.parent_execution_id);
    if (list) list.push(e.id);
    else children.set(e.parent_execution_id, [e.id]);
  }
  const stack = [focusId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const child of children.get(id) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      out.add(child);
      stack.push(child);
    }
  }
  return out;
}

/* ---------- stacked delegation timeline layout (#35) ---------- */

export type OwnerTimelineItem = {
  id: string;
  kind: 'event' | 'interruption';
  title: string;
  start: string;
  end?: string | null;
};

export type DelegationBlock = {
  id: string;
  /** 'execution' = task run; 'event'/'interruption' = owner timeline context. */
  kind: 'execution' | 'event' | 'interruption';
  laneKey: string;
  laneIndex: number;
  execution?: ExecutionLike;
  title: string;
  startMs: number;
  endMs: number;
  leftPct: number;
  widthPct: number;
  running: boolean;
  depth: number;
  /** Lineage depth inside its task tree (0 = root). */
  parentId: string | null;
};

export type DelegationLane = {
  key: string;
  label: string;
  actorType: ExecutionActorType;
  /** Minimum tree depth at which this actor appears (owner lane = 0). */
  depth: number;
  /** True for the always-present top owner lane. */
  owner: boolean;
  blocks: DelegationBlock[];
};

export type DelegationLayout = {
  windowStartMs: number;
  windowEndMs: number;
  lanes: DelegationLane[];
  edges: { fromId: string; toId: string }[];
  hiddenCount: number;
};

export const OWNER_LANE_KEY = '__owner__';

function actorKey(e: Pick<ExecutionLike, 'actor_type' | 'actor_label'>): string {
  const label = (e.actor_label ?? '').trim().toLowerCase();
  if (e.actor_type === 'self') return OWNER_LANE_KEY;
  return `${e.actor_type}|${label || 'unlabeled'}`;
}

function actorDisplayLabel(e: Pick<ExecutionLike, 'actor_type' | 'actor_label'>): string {
  if (e.actor_type === 'self') return 'You (own time)';
  const label = (e.actor_label ?? '').trim();
  if (e.actor_type === 'person') return label ? `Person · ${label}` : 'Person (unlabeled)';
  return label ? `Machine · ${label}` : 'Machine (unlabeled)';
}

function clipBlock(startMs: number, endMs: number, windowStartMs: number, windowEndMs: number) {
  const span = Math.max(1, windowEndMs - windowStartMs);
  const start = Math.max(windowStartMs, Math.min(windowEndMs, startMs));
  const end = Math.max(start, Math.min(windowEndMs, endMs));
  const leftPct = ((start - windowStartMs) / span) * 100;
  const widthPct = Math.max(0.4, ((end - start) / span) * 100);
  return { startMs: start, endMs: end, leftPct: Math.min(99.6, leftPct), widthPct: Math.min(100 - Math.min(99.6, leftPct), widthPct) };
}

/**
 * Computes the stacked top-to-bottom timeline (option A: actor lanes grouped
 * by actor type + label, ordered by minimum depth then label; owner lane first).
 *
 * `executions` should already be the full task trees needed for parent depth;
 * blocks outside the window are skipped. Owner lane includes self executions
 * plus optional events/interruptions for context.
 */
export function buildDelegationLayout(input: {
  executions: ExecutionLike[];
  ownerItems?: OwnerTimelineItem[];
  windowStartMs: number;
  windowEndMs: number;
  now?: number;
}): DelegationLayout {
  const now = input.now ?? Date.now();
  const windowStartMs = input.windowStartMs;
  const windowEndMs = Math.max(input.windowEndMs, windowStartMs + 1000);
  const executions = input.executions;

  // Depth relative to each tree root (parent links may cross task_id; trees are independent).
  const depthById = new Map<string, number>();
  const flat = flattenExecutionTree(buildExecutionTree(executions));
  for (const node of flat) depthById.set(node.execution.id, node.depth);

  type LaneDraft = { key: string; label: string; actorType: ExecutionActorType; depth: number; owner: boolean; execs: ExecutionLike[] };
  const drafts = new Map<string, LaneDraft>();
  drafts.set(OWNER_LANE_KEY, { key: OWNER_LANE_KEY, label: 'You (own time)', actorType: 'self', depth: 0, owner: true, execs: [] });

  let hiddenCount = 0;
  for (const e of executions) {
    const depth = depthById.get(e.id) ?? 0;
    const key = actorKey(e);
    let lane = drafts.get(key);
    if (!lane) {
      lane = { key, label: actorDisplayLabel(e), actorType: e.actor_type, depth, owner: false, execs: [] };
      drafts.set(key, lane);
    } else {
      lane.depth = Math.min(lane.depth, depth);
    }
    lane.execs.push(e);
  }

  const lanes: DelegationLane[] = [];
  const ordered = Array.from(drafts.values()).sort((a, b) => {
    if (a.owner !== b.owner) return a.owner ? -1 : 1;
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.label.localeCompare(b.label);
  });

  const blockById = new Map<string, DelegationBlock>();
  const includedIds = new Set<string>();

  for (const draft of ordered) {
    const blocks: DelegationBlock[] = [];
    if (draft.owner) {
      for (const item of input.ownerItems ?? []) {
        const start = isoMs(item.start);
        if (start === null) continue;
        const end = item.end ? isoMs(item.end) : null;
        const endMs = end !== null ? Math.max(start, end) : start + 15 * 60 * 1000;
        if (endMs < windowStartMs || start > windowEndMs) continue;
        const clipped = clipBlock(start, endMs, windowStartMs, windowEndMs);
        blocks.push({
          id: `owner-${item.kind}-${item.id}`,
          kind: item.kind,
          laneKey: draft.key,
          laneIndex: 0, // fixed after ordering below
          title: item.title,
          ...clipped,
          running: false,
          depth: 0,
          parentId: null,
        });
      }
    }
    for (const e of draft.execs) {
      const start = executionStartMs(e);
      const end = executionEndMs(e, now);
      if (end < windowStartMs || start > windowEndMs) {
        hiddenCount += 1;
        continue;
      }
      includedIds.add(e.id);
      const clipped = clipBlock(start, end, windowStartMs, windowEndMs);
      const block: DelegationBlock = {
        id: e.id,
        kind: 'execution',
        laneKey: draft.key,
        laneIndex: 0,
        execution: e,
        title: e.actor_label?.trim() || (e.actor_type === 'self' ? 'Own time' : e.actor_type === 'person' ? 'Person' : 'Machine'),
        ...clipped,
        running: e.status === 'running',
        depth: depthById.get(e.id) ?? 0,
        parentId: e.parent_execution_id,
      };
      blocks.push(block);
      blockById.set(e.id, block);
    }
    blocks.sort((a, b) => a.startMs - b.startMs || a.id.localeCompare(b.id));
    if (!draft.owner && blocks.length === 0) continue;
    lanes.push({
      key: draft.key,
      label: draft.label,
      actorType: draft.actorType,
      depth: draft.depth,
      owner: draft.owner,
      blocks,
    });
  }

  lanes.forEach((lane, index) => {
    for (const block of lane.blocks) block.laneIndex = index;
  });

  // Parent → child connectors for edges whose both endpoints are visible.
  const edges: { fromId: string; toId: string }[] = [];
  for (const e of executions) {
    if (!e.parent_execution_id || !includedIds.has(e.id) || !includedIds.has(e.parent_execution_id)) continue;
    if (!blockById.has(e.id) || !blockById.has(e.parent_execution_id)) continue;
    edges.push({ fromId: e.parent_execution_id, toId: e.id });
  }

  return { windowStartMs, windowEndMs, lanes, edges, hiddenCount };
}

/** Chooses a sensible display window when range bounds are open (lifetime/custom). */
export function delegationWindow(
  executions: Pick<ExecutionLike, 'started_at' | 'ended_at' | 'status'>[],
  ownerItems: OwnerTimelineItem[],
  bounds: { from: Date | null; to: Date | null },
  now: number = Date.now(),
): { windowStartMs: number; windowEndMs: number } {
  const starts: number[] = [];
  const ends: number[] = [];
  const consider = (startIso: string | null | undefined, endIso?: string | null) => {
    const s = isoMs(startIso);
    if (s === null) return;
    starts.push(s);
    const e = isoMs(endIso);
    ends.push(e !== null && e >= s ? e : Math.max(s, now));
  };
  for (const e of executions) consider(e.started_at, e.ended_at ?? (e.status === 'running' ? new Date(now).toISOString() : null));
  for (const item of ownerItems) consider(item.start, item.end ?? null);

  let windowStartMs = bounds.from ? bounds.from.getTime() : starts.length > 0 ? Math.min(...starts) : now;
  let windowEndMs = bounds.to ? bounds.to.getTime() : Math.max(now, ...ends, windowStartMs + 60 * 60 * 1000);
  if (!bounds.from) {
    const minStart = starts.length > 0 ? Math.min(...starts) : windowStartMs;
    // Include one hour of padding before the earliest item for readability.
    windowStartMs = Math.min(windowStartMs, minStart - 30 * 60 * 1000);
  }
  if (!bounds.to) {
    windowEndMs = Math.max(windowEndMs, windowStartMs + 60 * 60 * 1000);
  }
  return { windowStartMs, windowEndMs };
}

/** Elapsed relative format for labels/tooltips. */
export function originLabel(origin: ExecutionOrigin): string {
  return EXECUTION_ORIGINS.find((o) => o.value === origin)?.label ?? origin;
}

export function statusLabel(status: ExecutionStatus): string {
  return EXECUTION_STATUSES.find((s) => s.value === status)?.label ?? status;
}
