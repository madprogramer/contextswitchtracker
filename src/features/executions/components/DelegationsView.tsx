'use client';

/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { getDateBounds, formatDateTime, type DateRange } from '@/lib/utils/date';
import {
  OWNER_LANE_KEY,
  buildDelegationLayout,
  delegationWindow,
  executionDurationMs,
  executionLineage,
  formatDuration,
  originLabel,
  statusLabel,
  summarizeExecutions,
  type DelegationBlock,
  type ExecutionLike,
  type OwnerTimelineItem,
} from '@/lib/utils/executions';
import { useExecutions } from '../hooks/useExecutions';
import type { TaskExecution } from '../types';

type EventRow = { id: string; title: string; occurred_at: string };
type InterruptionRow = { id: string; title: string; occurred_at: string };

const LANE_ROW_PX = 56;
const LABEL_COL_PX = 136;

/** Read-only stacked delegation timeline (#35): actor lanes top-to-bottom, owner lane first. */
export function DelegationsView({ range }: { range: DateRange }) {
  const supabase = createClient();
  const { executions, loading, error, reload } = useExecutions();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [interruptions, setInterruptions] = useState<InterruptionRow[]>([]);
  const [taskTitles, setTaskTitles] = useState<Record<string, string>>({});
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMachine, setShowMachine] = useState(true);
  const [showPerson, setShowPerson] = useState(true);
  const [showSelf, setShowSelf] = useState(true);
  const [runningOnly, setRunningOnly] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const loadOwner = useCallback(async () => {
    const bounds = getDateBounds(range);
    let eq = supabase.from('events').select('id,title,occurred_at').eq('kind', 'log').order('occurred_at', { ascending: false }).limit(500);
    let iq = supabase.from('interruptions').select('id,title,occurred_at').order('occurred_at', { ascending: false }).limit(500);
    if (bounds.from) {
      eq = eq.gte('occurred_at', bounds.from.toISOString());
      iq = iq.gte('occurred_at', bounds.from.toISOString());
    }
    if (bounds.to) {
      eq = eq.lte('occurred_at', bounds.to.toISOString());
      iq = iq.lte('occurred_at', bounds.to.toISOString());
    }
    const [{ data: ev, error: evErr }, { data: intr, error: iErr }, { data: tasks, error: tErr }] = await Promise.all([
      eq,
      iq,
      supabase.from('tasks').select('id,title').limit(2000),
    ]);
    if (evErr || iErr || tErr) {
      setOwnerError(evErr?.message ?? iErr?.message ?? tErr?.message ?? 'Could not load timeline context.');
    } else {
      setOwnerError(null);
    }
    setEvents((ev ?? []) as EventRow[]);
    setInterruptions((intr ?? []) as InterruptionRow[]);
    const titles: Record<string, string> = {};
    for (const t of (tasks ?? []) as { id: string; title: string }[]) titles[t.id] = t.title;
    setTaskTitles(titles);
  }, [supabase, range]);

  useEffect(() => {
    void loadOwner();
  }, [loadOwner]);

  const ownerItems = useMemo<OwnerTimelineItem[]>(() => {
    const out: OwnerTimelineItem[] = [];
    for (const e of events) {
      out.push({
        id: e.id,
        kind: 'event',
        title: e.title,
        start: e.occurred_at,
        end: new Date(new Date(e.occurred_at).getTime() + 30 * 60 * 1000).toISOString(),
      });
    }
    for (const i of interruptions) {
      out.push({
        id: i.id,
        kind: 'interruption',
        title: i.title,
        start: i.occurred_at,
        end: new Date(new Date(i.occurred_at).getTime() + 30 * 60 * 1000).toISOString(),
      });
    }
    return out;
  }, [events, interruptions]);

  const bounds = useMemo(() => getDateBounds(range), [range]);
  const windowRange = useMemo(
    () => delegationWindow(executions, ownerItems, bounds, tick),
    [executions, ownerItems, bounds, tick],
  );

  const filteredExecutions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return executions.filter((e) => {
      if (e.actor_type === 'machine' && !showMachine) return false;
      if (e.actor_type === 'person' && !showPerson) return false;
      if (e.actor_type === 'self' && !showSelf) return false;
      if (runningOnly && e.status !== 'running') return false;
      if (q) {
        const taskTitle = taskTitles[e.task_id] ?? '';
        const hay = `${e.actor_label ?? ''}\n${taskTitle}\n${e.note ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [executions, query, showMachine, showPerson, showSelf, runningOnly, taskTitles]);

  const layout = useMemo(
    () => buildDelegationLayout({
      executions: filteredExecutions,
      ownerItems,
      windowStartMs: windowRange.windowStartMs,
      windowEndMs: windowRange.windowEndMs,
      now: tick,
    }),
    [filteredExecutions, ownerItems, windowRange, tick],
  );

  const allBlocks = useMemo(() => layout.lanes.flatMap((lane) => lane.blocks), [layout]);
  const blockById = useMemo(() => new Map(allBlocks.map((b) => [b.id, b])), [allBlocks]);
  const selected = selectedId ? blockById.get(selectedId) ?? null : null;
  const lineage = useMemo(
    () => (selected?.kind === 'execution' ? executionLineage(filteredExecutions, selected.id) : new Set<string>()),
    [selected, filteredExecutions],
  );
  const windowSummary = useMemo(() => {
    const overlapping = filteredExecutions.filter((e) => {
      const start = Date.parse(e.started_at);
      const end = e.ended_at ? Date.parse(e.ended_at) : tick;
      return end >= windowRange.windowStartMs && start <= windowRange.windowEndMs;
    });
    return summarizeExecutions(overlapping, tick);
  }, [filteredExecutions, windowRange, tick]);

  const visibleEdges = useMemo(() => {
    // Only draw connectors where both blocks are visible and belong to the same task tree.
    return layout.edges.filter((edge) => blockById.has(edge.fromId) && blockById.has(edge.toId));
  }, [layout.edges, blockById]);

  const windowSpan = Math.max(1, layout.windowEndMs - layout.windowStartMs);
  const axisTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => new Date(layout.windowStartMs + f * windowSpan));

  function blockColor(block: DelegationBlock): string {
    if (block.kind === 'event') return 'border-gray-400 bg-gray-100 text-gray-800';
    if (block.kind === 'interruption') return 'border-orange-400 bg-orange-100 text-orange-900';
    const e = block.execution!;
    if (e.status === 'running') return 'border-blue-500 bg-blue-100 text-blue-900';
    if (e.status === 'failed') return 'border-red-500 bg-red-100 text-red-900';
    if (e.status === 'cancelled') return 'border-gray-400 bg-gray-100 text-gray-600';
    if (e.actor_type === 'self') return 'border-emerald-600 bg-emerald-100 text-emerald-900';
    if (e.actor_type === 'person') return 'border-purple-500 bg-purple-100 text-purple-900';
    return 'border-slate-600 bg-slate-100 text-slate-900';
  }

  function blockLabel(block: DelegationBlock): string {
    const task = block.execution ? taskTitles[block.execution.task_id] : null;
    const base = block.kind === 'execution'
      ? (block.execution?.actor_label?.trim() || (block.execution?.actor_type === 'self' ? 'Me' : block.execution?.actor_type === 'person' ? 'Person' : 'Machine'))
      : block.kind === 'interruption' ? `Interruption: ${block.title}` : `Event: ${block.title}`;
    return task ? `${base} · ${task}` : base;
  }

  if (loading) return <p>Loading…</p>;

  const filteredList = [...filteredExecutions]
    .filter((e) => {
      const start = Date.parse(e.started_at);
      const end = e.ended_at ? Date.parse(e.ended_at) : tick;
      return end >= windowRange.windowStartMs && start <= windowRange.windowEndMs;
    })
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  const taskTitle = (id: string) => taskTitles[id] ?? 'Untitled / hidden task';

  return (
    <div className="space-y-4">
      <div className="rounded border p-3 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-medium">Delegation timeline</h2>
            <p className="text-xs text-gray-500">
              Read-only stacked actor lanes (owner lane at top, then delegating machines/people by tree depth).
              Self time and machine time are separate; wall-clock union is shown alongside summed durations.
              Same-task parent→child delegations are connected. Colors: blue running, red failed, gray cancelled, green own time, purple person.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => { void reload(); void loadOwner(); }}>Refresh</Button>
            <Link href="/tasks" className="rounded border px-3 py-2 text-sm">Open tasks</Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1"><input type="checkbox" checked={showMachine} onChange={(e) => setShowMachine(e.target.checked)} /> Machine</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={showPerson} onChange={(e) => setShowPerson(e.target.checked)} /> Person</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={showSelf} onChange={(e) => setShowSelf(e.target.checked)} /> Own time</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={runningOnly} onChange={(e) => setRunningOnly(e.target.checked)} /> Running only</label>
          <input
            className="rounded border px-2 py-1 text-xs"
            placeholder="Filter actor, task, note…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter delegation timeline"
          />
          {selected && <Button type="button" variant="ghost" onClick={() => setSelectedId(null)}>Clear selection</Button>}
        </div>

        {(error || ownerError) && (
          <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900" role="alert">{error ?? ownerError}</p>
        )}

        <div className="flex flex-wrap gap-3 text-xs text-gray-700">
          <span>Own: <strong>{formatDuration(windowSummary.ownMs)}</strong></span>
          <span>Delegated: <strong>{formatDuration(windowSummary.delegatedMs)}</strong> (machine {formatDuration(windowSummary.machineMs)}, people {formatDuration(windowSummary.personMs)})</span>
          <span>Wall-clock union: <strong>{formatDuration(windowSummary.wallClockMs)}</strong></span>
          <span>Summed runs: <strong>{formatDuration(windowSummary.totalMs)}</strong></span>
          {windowSummary.runningCount > 0 && <span className="text-blue-700">{windowSummary.runningCount} running live</span>}
          {layout.hiddenCount > 0 && <span className="text-gray-500">{layout.hiddenCount} run(s) outside window</span>}
        </div>
      </div>

      {/* Time axis */}
      <div className="overflow-x-auto rounded border bg-white">
        <div className="min-w-[680px]">
          <div className="grid grid-cols-1 border-b text-[11px] text-gray-500" style={{ paddingLeft: LABEL_COL_PX }}>
            <div className="relative h-6">
              {axisTicks.map((d, i) => (
                <span
                  key={i}
                  className="absolute top-1 whitespace-nowrap"
                  style={{
                    left: `${i * 25}%`,
                    transform: i === 0 ? 'none' : i === 4 ? 'translateX(-100%)' : 'translateX(-50%)',
                  }}
                >
                  {d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              ))}
            </div>
          </div>

          <div className="relative" style={{ height: layout.lanes.length * LANE_ROW_PX }}>
            {/* Vertical quarter grid lines */}
            {[0.25, 0.5, 0.75].map((f) => (
              <div
                key={f}
                className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-gray-200"
                style={{ left: `calc(${LABEL_COL_PX}px + ${f} * (100% - ${LABEL_COL_PX}px))` }}
                aria-hidden
              />
            ))}
            {/* Parent → child connectors */}
            <svg
              className="pointer-events-none absolute top-0 right-0"
              height={layout.lanes.length * LANE_ROW_PX}
              viewBox={`0 0 680 ${layout.lanes.length * LANE_ROW_PX}`}
              preserveAspectRatio="none"
              style={{ width: `calc(100% - ${LABEL_COL_PX}px)` }}
              aria-hidden
            >
              {visibleEdges.map((edge) => {
                const from = blockById.get(edge.fromId)!;
                const to = blockById.get(edge.toId)!;
                const x1 = ((from.leftPct + from.widthPct) / 100) * 680;
                const x2 = (to.leftPct / 100) * 680;
                const y1 = from.laneIndex * LANE_ROW_PX + LANE_ROW_PX / 2;
                const y2 = to.laneIndex * LANE_ROW_PX + LANE_ROW_PX / 2;
                const dim = selected && !(lineage.has(from.id) || lineage.has(to.id));
                return (
                  <path
                    key={`${edge.fromId}-${edge.toId}`}
                    d={`M ${x1} ${y1} C ${x1 + 18} ${y1}, ${x2 - 18} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={dim ? '#e5e7eb' : '#6b7280'}
                    strokeWidth={dim ? 1 : 1.5}
                    strokeDasharray="4 3"
                  />
                );
              })}
            </svg>

            {layout.lanes.map((lane) => (
              <div
                key={lane.key}
                className="grid grid-cols-1 items-center"
                style={{ height: LANE_ROW_PX }}
              >
                <div className="flex items-center gap-2" style={{ paddingLeft: 8, paddingRight: 8 }}>
                  <div className="shrink-0 truncate text-xs" style={{ width: LABEL_COL_PX - 16 }} title={lane.label}>
                    <span className={lane.owner ? 'font-semibold' : ''}>{lane.label}</span>
                    {lane.owner && lane.key === OWNER_LANE_KEY && <span className="ml-1 text-[10px] text-gray-400">lane 0</span>}
                  </div>
                  <div className="relative h-10 flex-1 rounded bg-gray-50">
                    {lane.blocks.map((block) => {
                      const inLineage = selected?.kind === 'execution' && block.kind === 'execution' && lineage.has(block.id);
                      const isSelected = selectedId === block.id;
                      const duration = block.kind === 'execution'
                        ? executionDurationMs(block.execution!, tick)
                        : Math.max(0, block.endMs - block.startMs);
                      const task = block.execution ? taskTitles[block.execution.task_id] : null;
                      return (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => setSelectedId(block.id)}
                          className={`absolute top-1 bottom-1 overflow-hidden whitespace-nowrap rounded border px-1.5 text-left text-[10px] leading-8 transition ${blockColor(block)} ${isSelected ? 'ring-2 ring-black z-10' : inLineage ? 'ring-2 ring-amber-500' : ''} ${block.running ? 'animate-pulse' : ''}`}
                          style={{
                            left: `${block.leftPct}%`,
                            width: `${Math.max(block.widthPct, 1.6)}%`,
                          }}
                          title={[
                            blockLabel(block),
                            task ? `Task: ${task}` : null,
                            `Duration: ${formatDuration(duration)}`,
                            block.execution ? `Status: ${statusLabel(block.execution.status)}` : null,
                            block.execution ? `Origin: ${originLabel(block.execution.origin)}` : null,
                            `${formatDateTime(new Date(block.startMs))} → ${formatDateTime(new Date(block.endMs))}`,
                          ].filter(Boolean).join('\n')}
                          aria-label={`${blockLabel(block)} — ${formatDuration(duration)}${block.running ? ' (running)' : ''}`}
                        >
                          {blockLabel(block)} · {formatDuration(duration)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {selected && (
        <div className="rounded border p-3 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{blockLabel(selected)}</h3>
            <Button type="button" variant="ghost" onClick={() => setSelectedId(null)}>Close</Button>
          </div>
          {selected.kind === 'execution' ? (
            <>
              <p>
                <strong>Task:</strong> {taskTitle(selected.execution!.task_id)}{' '}
                <Link href="/tasks" className="underline">Open in Tasks</Link>
              </p>
              <p>
                <strong>Actor:</strong> {selected.execution!.actor_type}
                {selected.execution!.actor_label ? ` · ${selected.execution!.actor_label}` : ''}
                {' · '}<strong>Status:</strong> {statusLabel(selected.execution!.status)}
                {' · '}<strong>Origin:</strong> {originLabel(selected.execution!.origin)}
                {' · '}<strong>Source:</strong> {selected.execution!.source}
              </p>
              <p>
                <strong>Start:</strong> {formatDateTime(new Date(selected.execution!.started_at))}
                {' → '}<strong>End:</strong>{' '}
                {selected.execution!.ended_at ? formatDateTime(new Date(selected.execution!.ended_at)) : 'running'}
                {' · '}<strong>Duration:</strong> {formatDuration(executionDurationMs(selected.execution!, tick))}
                {selected.execution!.external_id && <> · <span className="font-mono">ext:{selected.execution!.external_id}</span></>}
              </p>
              <p>
                <strong>Tree depth:</strong> {selected.depth}
                {selected.parentId && blockById.has(selected.parentId) && (
                  <>
                    {' · '}
                    <button type="button" className="underline" onClick={() => setSelectedId(selected.parentId)}>select parent delegation</button>
                  </>
                )}
                {selected.execution!.note && <> · <strong>Note:</strong> {selected.execution!.note}</>}
              </p>
            </>
          ) : (
            <p>
              <strong>{selected.kind === 'event' ? 'Event' : 'Interruption'}:</strong> {selected.title}
              {' · '}{formatDateTime(new Date(selected.startMs))} → {formatDateTime(new Date(selected.endMs))}
              {' · '}<Link href="/timeline" className="underline">Open in Timeline</Link>
            </p>
          )}
        </div>
      )}

      {/* Keyboard / mobile fallback list */}
      <details className="rounded border p-3">
        <summary className="cursor-pointer text-sm font-medium">List view (keyboard / mobile) — {filteredList.length} run(s)</summary>
        {filteredList.length === 0 ? (
          <p className="mt-2 text-xs text-gray-500">No runs match the current filters/range.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-xs">
            {filteredList.map((e: TaskExecution) => (
              <li key={e.id} className={`rounded border px-2 py-1 ${selectedId === e.id ? 'ring-2 ring-black' : ''}`}>
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => setSelectedId(e.id)}
                >
                  <span className="font-medium">{e.actor_type === 'self' ? 'Me' : `${e.actor_type}${e.actor_label ? ` · ${e.actor_label}` : ''}`}</span>
                  {' · '}{taskTitle(e.task_id)}
                  {' · '}{statusLabel(e.status)}
                  {' · '}{formatDuration(executionDurationMs(e as ExecutionLike, tick))}
                  {' · '}{formatDateTime(e.started_at)}
                  {e.ended_at ? ` → ${formatDateTime(e.ended_at)}` : ' → now'}
                  {e.parent_execution_id && <span className="text-gray-500"> · child of {e.parent_execution_id.slice(0, 8)}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
