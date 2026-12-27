'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { toLocalDateString } from '@/lib/utils/date';
import { scheduleToText } from '@/lib/utils/schedule';
import { setTaskCompleted } from '@/features/tasks/api';
import { useSchedule } from '../hooks/useSchedule';
import { useDayPrivacy } from '../hooks/useDayPrivacy';
import { addDays, daysFrom, groupByDay, startOfWeek, toCalItems, type CalItem, type ExternalEvent } from '../calendarItems';
import { rangeLabel } from '../rangePresets';
import { AgendaList, KIND_STYLE, WeekGrid } from './CalendarGrids';
import { NewTaskAt } from './NewTaskAt';
import { TodayExport } from './TodayExport';
import { calendarShareHref, dayExportSources } from '../todayExport';
import { TaskQuickEdit } from './TaskQuickEdit';
import { useExecutions } from '@/features/executions/hooks/useExecutions';
import { TaskExecutionPanel } from '@/features/executions/components/TaskExecutionPanel';
import { groupExecutionsByTask } from '@/features/executions/group';
import { track } from '@/lib/telemetry/client';
import { usePageView } from '@/features/telemetry/usePageView';

type Mode = 'agenda' | 'week';
type Sources = { tasks: boolean; events: boolean; interruptions: boolean; external: boolean };

const DEFAULT_SOURCES: Sources = { tasks: true, events: true, interruptions: false, external: true };
const STORAGE_KEY = 'cst.calendar.view';

function loadPrefs(): { mode: Mode; sources: Sources } {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as { mode?: Mode; sources?: Partial<Sources> };
      return { mode: parsed.mode === 'week' ? 'week' : 'agenda', sources: { ...DEFAULT_SOURCES, ...parsed.sources } };
    }
  } catch {
    // ignore corrupt prefs
  }
  return { mode: 'agenda', sources: DEFAULT_SOURCES };
}

/** External calendar items for the visible range (fetched server-side; URLs never reach the browser). */
function useExternalEvents(enabled: boolean, from: Date, to: Date) {
  const [events, setEvents] = useState<ExternalEvent[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const fromIso = from.toISOString();
  const toIso = to.toISOString();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      const res = await fetch(`/api/calendar/subscriptions/events?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`, { cache: 'no-store' });
      if (!res.ok || cancelled) return;
      const json = (await res.json()) as { subscriptions?: { name: string; error?: string; events: Omit<ExternalEvent, 'subName'>[] }[] };
      const subs = json.subscriptions ?? [];
      setEvents(subs.flatMap((s) => s.events.map((e) => ({ ...e, subName: s.name }))));
      setErrors(subs.filter((s) => s.error).map((s) => `${s.name}: ${s.error}`));
    })();
    return () => { cancelled = true; };
  }, [enabled, fromIso, toIso]);

  return { events: enabled ? events : [], errors: enabled ? errors : [] };
}

/** Agenda (default) + week view of tasks, events, interruptions and external calendars. */
export function CalendarView() {
  usePageView('page.calendar');
  const supabase = createClient();
  const [mode, setMode] = useState<Mode>('agenda');
  const [sources, setSources] = useState<Sources>(DEFAULT_SOURCES);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [anchor, setAnchor] = useState(() => startOfWeek(new Date()));
  const [selected, setSelected] = useState<CalItem | null>(null);
  const [creating, setCreating] = useState<{ date: string; time: string | null } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const prefs = loadPrefs();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate persisted prefs after mount (no SSR mismatch)
    setMode(prefs.mode);
    setSources(prefs.sources);
    setPrefsLoaded(true);
  }, []);

  useEffect(() => {
    if (prefsLoaded) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode, sources }));
  }, [mode, sources, prefsLoaded]);

  const span = mode === 'week' ? 7 : 14;
  const { from, to } = useMemo(() => {
    const end = addDays(anchor, span - 1);
    return { from: anchor, to: new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999) };
  }, [anchor, span]);
  const days = useMemo(() => daysFrom(anchor, span), [anchor, span]);
  const today = toLocalDateString(new Date());

  const scheduleSources = useMemo(
    () => ({ tasks: sources.tasks, events: sources.events, interruptions: sources.interruptions, unscheduledTasks: false }),
    [sources.tasks, sources.events, sources.interruptions],
  );
  const { items, loading, error, reload } = useSchedule(from, to, scheduleSources);
  const external = useExternalEvents(sources.external, from, to);
  const lights = useDayPrivacy(days[0], days[days.length - 1]);
  const executionsApi = useExecutions();
  const executionsByTask = useMemo(() => groupExecutionsByTask(executionsApi.executions), [executionsApi.executions]);

  function renderTaskTime(taskId: string, taskTitle: string, defaultExpanded = false) {
    return (
      <TaskExecutionPanel
        taskId={taskId}
        taskTitle={taskTitle}
        executions={executionsByTask.get(taskId) ?? []}
        onAdd={executionsApi.addExecution}
        onFinish={executionsApi.finishExecution}
        onUpdate={executionsApi.updateExecution}
        onRemove={executionsApi.removeExecution}
        defaultExpanded={defaultExpanded}
      />
    );
  }

  const calItems = useMemo(() => toCalItems(items, external.events), [items, external.events]);
  const byDay = useMemo(() => groupByDay(calItems), [calItems]);

  const refresh = useCallback(async () => {
    setSelected(null);
    setCreating(null);
    await reload();
  }, [reload]);

  async function toggleDone(item: CalItem) {
    if (!item.task) return;
    const completing = !item.done;
    const { error: err } = await setTaskCompleted(supabase, { id: item.task.id, sequence: item.task.sequence ?? 0 }, completing);
    if (err) console.error('toggle done:', err.message);
    else if (completing) track('task.complete');
    await reload();
  }

  async function copyText() {
    const text = scheduleToText(items, { format: 'text', title: `Schedule ${rangeLabel(from, to)}` });
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const toggle = (key: keyof Sources) => setSources((s) => ({ ...s, [key]: !s[key] }));
  const common = {
    days,
    byDay,
    today,
    levelFor: lights.levelFor,
    onDayLevel: (day: string, level: Parameters<typeof lights.setDayLevel>[1]) => void lights.setDayLevel(day, level),
    onSelect: (item: CalItem) => { if (item.kind === 'task') { setCreating(null); setSelected(item); } },
    onToggleDone: (item: CalItem) => void toggleDone(item),
    onNew: (date: string, time: string | null) => { setSelected(null); setCreating({ date, time }); },
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Calendar</h1>
          <p className="text-sm text-gray-500">{rangeLabel(from, to)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TodayExport sources={scheduleSources} />
          <Button type="button" variant="ghost" onClick={() => void copyText()} disabled={loading}>{copied ? 'Copied' : 'Copy as text'}</Button>
          <Link href={calendarShareHref(dayExportSources(scheduleSources))} className="rounded bg-black px-3 py-2 text-sm font-medium text-white">Share / export</Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded border overflow-hidden text-sm">
          {(['agenda', 'week'] as const).map((m) => (
            <button key={m} type="button" onClick={() => { setMode(m); track(m === 'week' ? 'calendar.view.week' : 'calendar.view.agenda'); }} className={`px-3 py-1 ${mode === m ? 'bg-black text-white' : 'bg-white'}`}>
              {m === 'agenda' ? 'Agenda (2 weeks)' : 'Week'}
            </button>
          ))}
        </div>
        <div className="inline-flex items-center gap-1 text-sm">
          <Button type="button" variant="ghost" onClick={() => setAnchor((a) => addDays(a, -7))} aria-label="Previous week">←</Button>
          <Button type="button" variant="ghost" onClick={() => setAnchor(startOfWeek(new Date()))}>This week</Button>
          <Button type="button" variant="ghost" onClick={() => setAnchor((a) => addDays(a, 7))} aria-label="Next week">→</Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {(['tasks', 'events', 'interruptions', 'external'] as const).map((key) => {
            const kind = key === 'tasks' ? 'task' : key === 'events' ? 'event' : key === 'interruptions' ? 'interruption' : 'external';
            return (
              <label key={key} className="flex items-center gap-1">
                <input type="checkbox" checked={sources[key]} onChange={() => toggle(key)} />
                <span className={`h-2 w-2 rounded-full ${KIND_STYLE[kind].dot}`} />
                {key === 'external' ? 'External calendars' : key[0].toUpperCase() + key.slice(1)}
              </label>
            );
          })}
        </div>
      </div>

      {(error || lights.error || executionsApi.error || external.errors.length > 0) && (
        <p className="text-xs text-red-700">{[error, lights.error, executionsApi.error, ...external.errors].filter(Boolean).join(' · ')}</p>
      )}

      {selected?.task && (
        <TaskQuickEdit
          key={selected.key}
          task={selected.task}
          onClose={() => setSelected(null)}
          onSaved={() => void refresh()}
          timeTracker={renderTaskTime(selected.task.id, selected.task.title, true)}
        />
      )}
      {creating && (
        <NewTaskAt key={`${creating.date}-${creating.time}`} date={creating.date} time={creating.time} onClose={() => setCreating(null)} onCreated={() => void refresh()} />
      )}

      {loading && items.length === 0 ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : mode === 'agenda' ? (
        <AgendaList {...common} renderTaskTime={renderTaskTime} />
      ) : (
        <WeekGrid {...common} />
      )}

      <p className="text-xs text-gray-500">
        The light next to each day sets how much share links show for that day; task lights are set per task.{' '}
        Export today / Export tomorrow and Share / export follow the Tasks / Events / Interruptions checkboxes above
        (so unchecking Events gives a tasks-only export; external calendars are not exported). Send a schedule and new
        share links start with the same sources.{' '}
        <Link href={`${calendarShareHref(dayExportSources(scheduleSources))}#share`} className="underline">Manage share links</Link>
      </p>
    </div>
  );
}
