'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { usePageView } from '@/features/telemetry/usePageView';
import { useTasks } from '@/features/tasks/hooks/useTasks';
import type { Task } from '@/features/tasks/types';
import { today } from '@/lib/utils/date';
import { track } from '@/lib/telemetry/client';
import {
  DEFAULT_LOAD_THRESHOLDS,
  addDaysToDay,
  applyMovesToTasks,
  computeDayLoads,
  dayDiff,
  findLoadClusters,
  findNextCalmDay,
  planPushDays,
  planPushToNextCalmDay,
  planSplitDay,
  taskDueDay,
  taskStartDay,
  type DayLoad,
  type LoadLevel,
  type LoadPlan,
  type LoadPlanContext,
} from '@/lib/utils/dayLoad';
import { useLoadEvents } from '../hooks/useLoadEvents';

const HORIZONS = [14, 21, 30] as const;
type Horizon = (typeof HORIZONS)[number];

const LEVEL_CLASS: Record<LoadLevel, string> = {
  calm: 'border-gray-200 bg-white',
  busy: 'border-amber-300 bg-amber-50',
  cluttered: 'border-red-400 bg-red-50',
};

const LEVEL_BADGE: Record<LoadLevel, string> = {
  calm: 'bg-emerald-100 text-emerald-800',
  busy: 'bg-amber-100 text-amber-900',
  cluttered: 'bg-red-100 text-red-800',
};

const LEVEL_METER: Record<LoadLevel, string> = {
  calm: 'bg-emerald-400',
  busy: 'bg-amber-400',
  cluttered: 'bg-red-500',
};

const EVENT_KIND_SHORT: Record<string, string> = {
  log: 'log',
  appointment: 'appt',
  key_date: 'key date',
};

const ROLE_BADGE: Record<string, string> = {
  starting: 'bg-blue-100 text-blue-800',
  due: 'bg-rose-100 text-rose-800',
  ongoing: 'bg-violet-100 text-violet-800',
};

function dayTitle(day: string) {
  const d = new Date(`${day}T00:00:00`);
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

type ActivePlan = { plan: LoadPlan; label: string };

export function LoadView() {
  usePageView('page.load');
  const { tasks, dependencies, updateTask, loading: tasksLoading } = useTasks();
  const todayStr = today();
  const [horizon, setHorizon] = useState<Horizon>(14);
  const days = useMemo(
    () => Array.from({ length: horizon }, (_, i) => addDaysToDay(todayStr, i)),
    [todayStr, horizon],
  );
  const fromIso = useMemo(() => new Date(`${days[0]}T00:00:00`).toISOString(), [days]);
  const toIso = useMemo(
    () => new Date(`${days[days.length - 1]}T23:59:59.999`).toISOString(),
    [days],
  );
  const { events, loading: eventsLoading, error: eventsError } = useLoadEvents(fromIso, toIso);

  const [plan, setPlan] = useState<ActivePlan | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLElement | null>(null);

  // Coalesce linked task ↔ event pairs so a converted pair counts once.
  const loadEvents = useMemo(() => {
    const activeTaskIds = new Set(tasks.filter((t) => !t.archived_at).map((t) => t.id));
    const activeSourceEventIds = new Set(
      tasks
        .filter((t) => !t.archived_at && t.source_event_id)
        .map((t) => t.source_event_id as string),
    );
    return events.filter((event) => {
      if (activeSourceEventIds.has(event.id)) return false;
      if (event.seriesId && activeSourceEventIds.has(event.seriesId)) return false;
      if (event.sourceTaskId && activeTaskIds.has(event.sourceTaskId)) return false;
      return true;
    });
  }, [events, tasks]);

  const loads = useMemo(
    () => computeDayLoads({ days, tasks, events: loadEvents, dependencies }),
    [days, tasks, loadEvents, dependencies],
  );
  const clusters = useMemo(() => findLoadClusters(loads), [loads]);
  const loadByDay = useMemo(() => new Map(loads.map((load) => [load.day, load])), [loads]);
  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const planCtx = useMemo<LoadPlanContext>(
    () => ({ tasks, dependencies, days, events: loadEvents }),
    [tasks, dependencies, days, loadEvents],
  );

  useEffect(() => {
    if (!plan) return;
    previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [plan]);

  const preview = useMemo(() => {
    if (!plan || plan.plan.moves.length === 0) return null;
    const afterTasks = applyMovesToTasks(tasks, plan.plan.moves);
    const afterLoads = computeDayLoads({ days, tasks: afterTasks, events: loadEvents, dependencies });
    const beforeByDay = new Map(loads.map((load) => [load.day, load]));
    const changed = afterLoads.filter((load) => {
      const before = beforeByDay.get(load.day);
      return before && (before.score !== load.score || before.level !== load.level);
    });
    return { changed };
  }, [plan, tasks, days, loadEvents, dependencies, loads]);

  function showPlan(nextPlan: LoadPlan, label: string) {
    setNotice(null);
    setApplyError(null);
    setPlan({ plan: nextPlan, label });
  }

  function openPushDay(load: DayLoad) {
    showPlan(planPushDays(planCtx, [load.day], 1), `Push ${load.day} · +1 day`);
  }

  function openPushNextCalm(load: DayLoad) {
    const target = findNextCalmDay(loads, load.day);
    const nextPlan = planPushToNextCalmDay(planCtx, load.day);
    const label = target
      ? `Push ${load.day} to next calm day (${target}, +${dayDiff(load.day, target)}d)`
      : `Push ${load.day} to next calm day`;
    showPlan(nextPlan, label);
  }

  function openSplitDay(load: DayLoad) {
    showPlan(planSplitDay(planCtx, load.day), `Split ${load.day} across later days`);
  }

  function openPushCluster(cluster: { days: string[]; startDay: string; endDay: string }) {
    const label = cluster.startDay === cluster.endDay
      ? `Push cluster ${cluster.startDay} · +1 day`
      : `Push cluster ${cluster.startDay} → ${cluster.endDay} · +1 day`;
    showPlan(planPushDays(planCtx, cluster.days, 1), label);
  }

  function openSplitCluster(cluster: { days: string[] }) {
    const peak = cluster.days
      .map((day) => loadByDay.get(day))
      .filter((load): load is DayLoad => Boolean(load))
      .reduce((best, next) => (next.score > best.score ? next : best));
    showPlan(planSplitDay(planCtx, peak.day), `Split peak day ${peak.day}`);
  }

  async function applyPlan() {
    if (!plan || busy || plan.plan.moves.length === 0) return;
    const current = plan;
    setBusy(true);
    setApplyError(null);
    setNotice(null);
    let updated = 0;
    const failed: string[] = [];
    for (const move of current.plan.moves) {
      const patch: Partial<Task> = {};
      if (move.fromStart !== move.toStart) patch.dtstart_at = move.toStart;
      if (move.fromDue !== move.toDue) patch.due_at = move.toDue;
      if (Object.keys(patch).length === 0) continue;
      const row = await updateTask(move.taskId, patch);
      if (row) updated++;
      else failed.push(move.title);
    }
    setBusy(false);
    setPlan(null);
    if (updated > 0) track(current.plan.action === 'split' ? 'task.load.split' : 'task.load.push');
    if (failed.length > 0) {
      setApplyError(`Could not move ${failed.length} task(s): ${failed.join(', ')}. Re-open the action to retry.`);
    }
    if (updated > 0) {
      setNotice(
        `Applied the ${current.plan.action} plan: moved ${updated} task(s)${failed.length > 0 ? ` (${failed.length} failed)` : ''}.`,
      );
    }
  }

  if (tasksLoading || eventsLoading) return <p>Loading…</p>;

  const clutteredCount = loads.filter((load) => load.level === 'cluttered').length;
  const busyCount = loads.filter((load) => load.level === 'busy').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Day load &amp; clutter</h1>
          <p className="text-sm text-gray-500">
            Upcoming days by load: tasks starting, in-process tasks spanning the day (ongoing), tasks due, and calendar
            appointments / key dates (timeline logs do not count). Pending tasks with a wide start→due window count on
            their start and due days, not every day in between.{' '}
            Calm 0–{DEFAULT_LOAD_THRESHOLDS.busy - 1} · Busy {DEFAULT_LOAD_THRESHOLDS.busy}–{DEFAULT_LOAD_THRESHOLDS.cluttered - 1} · Cluttered {DEFAULT_LOAD_THRESHOLDS.cluttered}+.
            Clusters are contiguous busy/cluttered days. Push or split tasks explicitly — a preview shows every move,
            and hard dependencies cascade so a prerequisite never lands after its dependent.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <span className="text-gray-500">Horizon</span>
          {HORIZONS.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => { setHorizon(h); setPlan(null); }}
              className={`rounded border px-2 py-1 ${horizon === h ? 'bg-black text-white' : 'bg-white'}`}
            >
              {h}d
            </button>
          ))}
        </div>
      </div>

      {(eventsError || applyError) && (
        <div className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-900" role="alert">
          {eventsError && <p>{eventsError}</p>}
          {applyError && <p>{applyError}</p>}
        </div>
      )}
      {notice && (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" role="status">
          <p>{notice}</p>
        </div>
      )}

      <section className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
        <span>Days: <b>{loads.length}</b></span>
        <span>Busy: <b>{busyCount}</b></span>
        <span>Cluttered: <b className={clutteredCount > 0 ? 'text-red-700' : ''}>{clutteredCount}</b></span>
        <span>Clusters: <b>{clusters.length}</b></span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> calm
          <span className="ml-2 h-2 w-2 rounded-full bg-amber-400" /> busy
          <span className="ml-2 h-2 w-2 rounded-full bg-red-500" /> cluttered
        </span>
        <span>
          <Link href="/tasks" className="underline">← Tasks</Link> ·{' '}
          <Link href="/guide#task-load" className="underline">Clutter guide</Link>
        </span>
      </section>

      {plan && (
        <section
          ref={previewRef}
          id="load-preview"
          className="scroll-mt-4 space-y-2 rounded border-2 border-black bg-white p-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-medium">Preview: {plan.label}</h2>
              <p className="text-xs text-gray-500">
                Nothing has moved yet. Review the dates, warnings and resulting day intensity, then apply.
              </p>
            </div>
            <Button type="button" variant="ghost" onClick={() => setPlan(null)} disabled={busy}>
              Discard
            </Button>
          </div>

          {plan.plan.moves.length > 0 ? (
            <>
              <ul className="space-y-1 text-sm">
                {plan.plan.moves.map((move) => (
                  <li key={move.taskId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded border border-gray-200 px-2 py-1">
                    <Link href={`/tasks#task-${move.taskId}`} className="font-medium underline decoration-dotted">
                      {move.title}
                    </Link>
                    <span className="text-xs text-gray-600">
                      {move.fromDay} → {move.toDay}
                      {move.shiftDays !== 0 ? ` (${move.shiftDays > 0 ? '+' : ''}${move.shiftDays}d)` : ''}
                    </span>
                    {move.reason === 'dependency' ? (
                      <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] text-violet-800" title="Moved automatically so this dependent starts and finishes after its prerequisite">
                        dependency · after “{move.causedByTitle}”
                      </span>
                    ) : (
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${move.reason === 'split' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-700'}`}>
                        {move.reason}
                      </span>
                    )}
                  </li>
                ))}
              </ul>

              {preview && preview.changed.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-gray-700">Day intensity after applying</p>
                  <ul className="flex flex-wrap gap-1 text-xs">
                    {preview.changed.map((load) => {
                      const before = loadByDay.get(load.day);
                      return (
                        <li key={load.day} className={`rounded border px-2 py-0.5 ${LEVEL_CLASS[load.level]}`}>
                          {dayTitle(load.day)}: {before?.score ?? '?'} → {load.score} ({load.level})
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {plan.plan.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-900">
                  {plan.plan.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void applyPlan()} disabled={busy}>
                  {busy ? 'Applying…' : `Apply ${plan.plan.moves.length} move(s)`}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setPlan(null)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              {plan.plan.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-900">
                  {plan.plan.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              )}
              <Button type="button" variant="ghost" onClick={() => setPlan(null)}>Close</Button>
            </>
          )}
        </section>
      )}

      {clusters.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Clusters</h2>
          <ul className="space-y-2">
            {clusters.map((cluster) => {
              const peak = cluster.days
                .map((day) => loadByDay.get(day))
                .filter((load): load is DayLoad => Boolean(load))
                .reduce((best, next) => (next.score > best.score ? next : best));
              return (
                <li key={cluster.id} className={`rounded border p-2 text-sm ${LEVEL_CLASS[cluster.peakLevel]}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {cluster.startDay === cluster.endDay
                          ? dayTitle(cluster.startDay)
                          : `${dayTitle(cluster.startDay)} → ${dayTitle(cluster.endDay)}`}
                        <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${LEVEL_BADGE[cluster.peakLevel]}`}>
                          peak {cluster.peakLevel} · {cluster.peakScore}
                        </span>
                      </p>
                      <p className="text-xs text-gray-600">
                        {cluster.days.length} day(s) · total score {cluster.totalScore}
                        {cluster.clutteredDays > 0 ? ` · ${cluster.clutteredDays} cluttered` : ''}
                        {' · '}peak day {peak.day}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 text-xs">
                      <button
                        type="button"
                        className="rounded border bg-white px-2 py-1 hover:bg-gray-50"
                        onClick={() => openPushCluster(cluster)}
                      >
                        Push cluster +1d
                      </button>
                      <button
                        type="button"
                        className="rounded border bg-white px-2 py-1 hover:bg-gray-50"
                        onClick={() => openSplitCluster(cluster)}
                      >
                        Split peak day
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="grid gap-2 sm:grid-cols-2">
        {loads.map((load) => {
          const isToday = load.day === todayStr;
          const anchoredTasks = load.tasks.filter((entry) =>
            taskStartDay(entry.task) === load.day || taskDueDay(entry.task) === load.day,
          );
          const nextCalm = findNextCalmDay(loads, load.day);
          return (
            <article
              key={load.day}
              className={`space-y-2 rounded border p-2 text-sm ${LEVEL_CLASS[load.level]} ${isToday ? 'ring-2 ring-black/40' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-sm font-semibold">{dayTitle(load.day)}</h2>
                  {isToday && <span className="rounded bg-black px-1.5 py-0.5 text-[10px] text-white">today</span>}
                  <span className="text-[11px] text-gray-500">{load.day}</span>
                </div>
                <span className={`rounded px-1.5 py-0.5 text-xs ${LEVEL_BADGE[load.level]}`}>
                  {load.level} · {load.score}
                </span>
              </div>

              <div className="flex gap-0.5" aria-hidden>
                {Array.from({ length: 8 }, (_, index) => (
                  <span
                    key={index}
                    className={`h-1.5 flex-1 rounded ${index < Math.min(load.score, 8) ? LEVEL_METER[load.level] : 'bg-gray-200'}`}
                  />
                ))}
              </div>

              <p className="text-xs text-gray-600">
                starts <b>{load.counts.starting}</b> · ongoing <b>{load.counts.ongoing}</b> · due <b>{load.counts.due}</b> · events <b>{load.counts.events}</b>
                {load.counts.blocked > 0 && (
                  <> · <span className="font-medium text-amber-800">blocked {load.counts.blocked}</span></>
                )}
              </p>

              {load.tasks.length > 0 && (
                <ul className="space-y-1">
                  {load.tasks.map((entry) => {
                    const blockers = entry.blockingPrerequisiteIds.map((id) => tasksById.get(id)?.title ?? 'missing task');
                    return (
                      <li key={`${entry.task.id}-${entry.role}`} className="flex flex-wrap items-center gap-1 text-xs">
                        <span className={`rounded px-1 py-0.5 text-[10px] ${ROLE_BADGE[entry.role]}`}>
                          {entry.role === 'starting' && entry.dueToday ? 'starts · due' : entry.role}
                        </span>
                        <Link href={`/tasks#task-${entry.task.id}`} className="break-words underline decoration-dotted">
                          {entry.task.title}
                        </Link>
                        {entry.blocked && (
                          <span
                            className="rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-900"
                            title={`Waiting for hard prerequisite(s): ${blockers.join(', ')}`}
                          >
                            blocked by {blockers[0] ?? 'prerequisite'}{blockers.length > 1 ? ` +${blockers.length - 1}` : ''}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {load.events.length > 0 && (
                <ul className="space-y-0.5">
                  {load.events.map((event, index) => (
                    <li key={`${event.id}-${index}`} className="flex flex-wrap items-center gap-1 text-xs text-sky-900">
                      <span className="rounded bg-sky-100 px-1 py-0.5 text-[10px]">
                        {EVENT_KIND_SHORT[event.eventKind ?? 'log'] ?? 'event'}
                      </span>
                      <span className="break-words">{event.title}</span>
                    </li>
                  ))}
                </ul>
              )}

              {load.score === 0 && <p className="text-xs text-gray-400">— nothing scheduled</p>}

              {anchoredTasks.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1 text-xs">
                  <button
                    type="button"
                    className="rounded border bg-white px-2 py-1 hover:bg-gray-50"
                    onClick={() => openPushDay(load)}
                  >
                    Push +1d
                  </button>
                  <button
                    type="button"
                    className="rounded border bg-white px-2 py-1 hover:bg-gray-50"
                    onClick={() => openPushNextCalm(load)}
                    disabled={!nextCalm}
                    title={nextCalm ? `Shift tasks to ${nextCalm}` : 'No calmer day later in the horizon'}
                  >
                    Next calm day
                  </button>
                  <button
                    type="button"
                    className="rounded border bg-white px-2 py-1 hover:bg-gray-50"
                    onClick={() => openSplitDay(load)}
                    disabled={load.score <= DEFAULT_LOAD_THRESHOLDS.busy}
                    title="Spread movable tasks across later days up to the busy threshold"
                  >
                    Split
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </section>

      <p className="text-xs text-gray-500">
        Load counts each active task once per day it occupies: tasks that start that day, are due that day, or are
        IN-PROCESS and span it (ongoing; a task starting and due the same day counts as starting). Pending tasks with a
        start→due window only count on their start and due days. Calendar appointments and key dates count as events;
        timeline logs do not, and converted task ↔ event pairs are coalesced so they count once. Push and split move
        anchored tasks (start or due that day) only — events and ongoing in-process spans stay put. Hard dependencies are never violated: when a prerequisite
        moves later, its open hard dependents cascade to start/finish after it (shown in the preview); soft dependencies
        only warn. Dates are not changed until you click <strong>Apply</strong>.{' '}
        <Link href="/guide#task-load" className="underline">Guide</Link> ·{' '}
        <Link href="/guide#task-dependencies" className="underline">Dependencies guide</Link>
      </p>
    </div>
  );
}
