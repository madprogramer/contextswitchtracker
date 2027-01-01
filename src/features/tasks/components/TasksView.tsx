'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { LinkPicker } from '@/components/ui/LinkPicker';
import { Textarea } from '@/components/ui/Textarea';
import { downloadICS } from '@/lib/utils/ics';
import { buildVTodoCalendar, parseVTodos, type ParsedVTodo, type VTodoInput } from '@/lib/utils/vtodo';
import { taskDependencySummary, taskIcsRelations, type TaskIcsRelation } from '@/lib/utils/taskDependencies';
import Link from 'next/link';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { isTaskCarried, taskLifecycleStatus } from '@/lib/utils/lifecycle';
import { useTasks } from '../hooks/useTasks';
import { DateTimeInput } from './DateTimeInput';
import { TaskHistoryChart } from './TaskHistoryChart';
import { EMPTY_FIELD, fieldToStored, formatTaskWhen, storedToField, type DateTimeField } from '../scheduleFields';
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskList, type TaskStatus } from '../types';
import { track } from '@/lib/telemetry/client';
import { usePageView } from '@/features/telemetry/usePageView';
import { AttachmentSection } from '@/features/attachments/components/AttachmentSection';
import { StagedFilesPicker } from '@/features/attachments/components/StagedFilesPicker';
import { useAttachments } from '@/features/attachments/hooks/useAttachments';
import { TodayExport } from '@/features/calendar/components/TodayExport';
import { convertTaskToEventLink } from '@/features/calendar/conversion';
import { taskFromRow } from '@/lib/utils/schedule';
import { OutcomeNoteEditor } from './OutcomeNoteEditor';
import { useExecutions } from '@/features/executions/hooks/useExecutions';
import { TaskExecutionPanel } from '@/features/executions/components/TaskExecutionPanel';
import { AutomationTokensCard } from '@/features/executions/components/AutomationTokensCard';
import { groupExecutionsByTask } from '@/features/executions/group';
import { TaskDependencyPanel } from './TaskDependencyPanel';
import {
  availableGoalLineages,
  indexGoalLineages,
  linkedGoalLineagesForTask,
} from '@/features/goals/lineage';

const BROWSER_TZ = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';

function toVTodo(task: Task, lists: TaskList[], related?: TaskIcsRelation[]): VTodoInput {
  const list = lists.find((l) => l.id === task.list_id);
  return {
    uid: task.uid,
    title: task.title,
    notes: task.notes,
    dtstart: task.dtstart_at,
    due: task.due_at,
    dueAllDay: task.due_all_day ?? null,
    dtstartAllDay: task.dtstart_all_day ?? null,
    timeZone: BROWSER_TZ,
    priority: task.priority,
    status: task.status,
    percentComplete: task.percent_complete,
    completedAt: task.completed_at,
    categories: list ? [list.name] : [],
    related,
    sequence: task.sequence,
  };
}

const PRIORITY_LABEL: Record<number, string> = {
  1: 'P1', 2: 'P2', 3: 'P3', 4: 'P4', 5: 'P5', 6: 'P6', 7: 'P7', 8: 'P8', 9: 'P9',
};

export function TasksView() {
  usePageView('page.tasks');
  const supabase = createClient();
  const {
    tasks,
    lists,
    goals,
    links,
    outcomes,
    dependencies,
    loading,
    addTask,
    createList,
    toggleDone,
    updateTask,
    removeTask,
    importVTodos,
    addDependency,
    updateDependency,
    removeDependency,
    linkTaskToGoal,
    unlinkTaskFromGoal,
    carryOverTask,
    failTask,
    resetTask,
    promoteToGoal,
    reload,
  } = useTasks();
  const attachments = useAttachments();
  const executionsApi = useExecutions();
  const executionsByTask = useMemo(() => groupExecutionsByTask(executionsApi.executions), [executionsApi.executions]);
  const goalLineageIndex = useMemo(() => indexGoalLineages(goals), [goals]);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string[]>([]);

  // add form
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState<DateTimeField>(EMPTY_FIELD);
  const [start, setStart] = useState<DateTimeField>(EMPTY_FIELD);
  const [priority, setPriority] = useState(0);
  const [listId, setListId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [newListName, setNewListName] = useState('');

  // list filter / editing
  const [filterList, setFilterList] = useState('');
  const [filterDependency, setFilterDependency] = useState<'all' | 'ready' | 'blocked'>('all');
  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const handledHashRef = useRef<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [movingEventId, setMovingEventId] = useState<string | null>(null);
  const [carryBusy, setCarryBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editDue, setEditDue] = useState<DateTimeField>(EMPTY_FIELD);
  const [editStart, setEditStart] = useState<DateTimeField>(EMPTY_FIELD);
  const [editPriority, setEditPriority] = useState(0);
  const [editStatus, setEditStatus] = useState<TaskStatus>('NEEDS-ACTION');
  const [editListId, setEditListId] = useState('');

  // import
  const [importPreview, setImportPreview] = useState<{ name: string; todos: ParsedVTodo[] } | null>(null);
  const [importResult, setImportResult] = useState('');
  const [pasteIcs, setPasteIcs] = useState('');
  const [now, setNow] = useState(0);

  // bulk scheduling
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStart, setBulkStart] = useState<DateTimeField>(EMPTY_FIELD);
  const [bulkDue, setBulkDue] = useState<DateTimeField>(EMPTY_FIELD);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- snapshot for overdue checks
    setNow(Date.now());
  }, []);

  // Jump to a task linked from another view (/tasks#task-<id>), opening Done / failed when needed.
  useEffect(() => {
    if (loading) return;
    const hash = window.location.hash;
    if (!hash.startsWith('#task-') || handledHashRef.current === hash) return;
    handledHashRef.current = hash;
    const id = decodeURIComponent(hash.slice('#task-'.length));
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    if (task.archived_at) {
      window.location.replace(`/outcomes#task-${encodeURIComponent(id)}`);
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- respond to incoming deep-link hash
    setHighlightTaskId(id);
    if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
      setDoneOpen(true);
    }
  }, [loading, tasks]);

  useEffect(() => {
    if (!highlightTaskId) return;
    const raf = requestAnimationFrame(() => {
      document.getElementById(`task-${highlightTaskId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    const timer = window.setTimeout(() => setHighlightTaskId(null), 2400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [highlightTaskId, doneOpen]);

  const listName = useMemo(() => {
    const map = new Map(lists.map((l) => [l.id, l.name]));
    return (id: string | null) => (id ? map.get(id) ?? 'list' : null);
  }, [lists]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !title.trim()) return;
    setSubmitting(true);
    const dueStored = fieldToStored(due, 'due');
    const startStored = fieldToStored(start, 'start');
    const draft = {
      title,
      notes,
      due_at: dueStored.iso,
      due_all_day: dueStored.allDay,
      dtstart_at: startStored.iso,
      dtstart_all_day: startStored.allDay,
      priority,
      list_id: listId || null,
    };
    setTitle('');
    setNotes('');
    setDue(EMPTY_FIELD);
    setStart(EMPTY_FIELD);
    setPriority(0);
    const created = await addTask(draft);
    if (created) {
      track('task.create');
      if (stagedFiles.length > 0) {
        const errs = await attachments.uploadMany({ type: 'task', id: created.id }, stagedFiles);
        setStagedFiles([]);
        if (errs.length > 0) setAttachmentNotice(errs);
        else setAttachmentNotice([]);
      }
    }
    setSubmitting(false);
  }

  async function removeTaskWithAttachments(taskId: string) {
    const errs = await attachments.removeForEntity({ type: 'task', id: taskId });
    if (errs.length > 0) {
      setAttachmentNotice(errs);
      return;
    }
    await removeTask(taskId);
  }

  /**
   * Non-destructive conversion: creates a linked calendar entry, copies
   * attachments, archives the task (outcome history/provenance kept).
   */
  async function moveTaskToEvent(task: Task) {
    if (movingEventId) return;
    setMovingEventId(task.id);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setMovingEventId(null); return; }
    const res = await convertTaskToEventLink(
      supabase,
      userData.user.id,
      taskFromRow(task as unknown as Record<string, unknown>),
      attachments,
    );
    if (res.error) {
      setAttachmentNotice([`Could not convert task to event: ${res.error}`]);
      setMovingEventId(null);
      return;
    }
    setAttachmentNotice(['Created linked calendar entry; task archived (restore/history under Outcomes & capacity).']);
    track('task.convert_to_event');
    await reload();
    setMovingEventId(null);
  }

  async function onPromote(task: Task) {
    if (convertingId) return;
    setConvertingId(task.id);
    const goal = await promoteToGoal(task);
    if (goal) {
      const errs = await attachments.copyForEntity({ type: 'task', id: task.id }, { type: 'goal', id: goal.id });
      if (errs.length > 0) setAttachmentNotice(errs);
    }
    setConvertingId(null);
  }

  async function carryOverAll(toCarry: Task[]) {
    if (carryBusy || toCarry.length === 0) return;
    setCarryBusy(true);
    for (const task of toCarry) await carryOverTask(task);
    setCarryBusy(false);
  }

  function startEdit(task: Task) {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditNotes(task.notes ?? '');
    setEditDue(storedToField(task.due_at, task.due_all_day, 'due'));
    setEditStart(storedToField(task.dtstart_at, task.dtstart_all_day, 'start'));
    setEditPriority(task.priority);
    setEditStatus(task.status);
    setEditListId(task.list_id ?? '');
  }

  async function saveEdit(task: Task) {
    await updateTask(task.id, {
      title: editTitle,
      notes: editNotes.trim() || null,
      due_at: fieldToStored(editDue, 'due').iso,
      due_all_day: fieldToStored(editDue, 'due').allDay,
      dtstart_at: fieldToStored(editStart, 'start').iso,
      dtstart_all_day: fieldToStored(editStart, 'start').allDay,
      priority: editPriority,
      status: editStatus,
      list_id: editListId || null,
    });
    setEditingId(null);
  }

  function exportTask(task: Task) {
    const uidByTaskId = new Map(tasks.map((t) => [t.id, t.uid]));
    const related = taskIcsRelations(task.id, dependencies, uidByTaskId);
    downloadICS(`cst-task-${task.uid.slice(-8)}`, buildVTodoCalendar([toVTodo(task, lists, related)]));
    track('task.export_ics');
  }

  function exportAll() {
    const uidByTaskId = new Map(tasks.map((t) => [t.id, t.uid]));
    const visibleUids = new Set(visible.map((t) => t.uid));
    downloadICS(
      'cst-tasks',
      buildVTodoCalendar(
        visible.map((t) =>
          toVTodo(
            t,
            lists,
            taskIcsRelations(t.id, dependencies, uidByTaskId).filter((r) => visibleUids.has(r.uid)),
          ),
        ),
      ),
    );
    track('task.export_ics');
  }

  async function onImportFile(file: File) {
    const text = await file.text();
    const todos = parseVTodos(text);
    setImportPreview({ name: file.name, todos });
    setImportResult('');
  }

  function parsePasted() {
    const todos = parseVTodos(pasteIcs);
    setImportPreview({ name: 'pasted text', todos });
    setImportResult('');
  }

  async function confirmImport() {
    if (!importPreview) return;
    const { imported, skipped, dependenciesImported } = await importVTodos(importPreview.todos);
    if (imported > 0) track('task.import');
    setImportResult(
      `Imported ${imported} task(s) and ${dependenciesImported} dependency edge(s); skipped ${skipped} (already present or incomplete).`,
    );
    setImportPreview(null);
    setPasteIcs('');
  }

  if (loading) return <p>Loading…</p>;

  // Archived/converted tasks live under Outcomes & capacity (storage is not deleted).
  const activeTasks = tasks.filter((t) => !t.archived_at);
  const open = activeTasks.filter((t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED');
  const done = activeTasks.filter((t) => t.status === 'COMPLETED' || t.status === 'CANCELLED');
  const tasksById = new Map(tasks.map((t) => [t.id, t]));
  const dependencySummaryById = new Map(
    tasks.map((t) => [t.id, taskDependencySummary(t, dependencies, tasksById)]),
  );
  const matchesFilter = (t: Task) => {
    if (filterList && t.list_id !== filterList) return false;
    const dep = dependencySummaryById.get(t.id);
    if (filterDependency === 'blocked') return Boolean(dep?.blocked);
    if (filterDependency === 'ready') return Boolean(dep?.ready);
    return true;
  };
  const visible = open.filter(matchesFilter);
  const readyOpenCount = open.filter((t) => dependencySummaryById.get(t.id)?.ready).length;
  const blockedOpenCount = open.filter((t) => dependencySummaryById.get(t.id)?.blocked).length;
  const nowDate = new Date(now);
  const carriedOpen = visible.filter((t) => isTaskCarried(t, nowDate));
  const overdueOpen = now > 0
    ? open.filter((t) => t.due_at && new Date(t.due_at).getTime() < now)
    : [];
  const missingDueOpen = open.filter((t) => !t.due_at);
  const selectedOpen = open.filter((t) => selectedIds.has(t.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectForScheduling(tasks: Task[]) {
    setSelectMode(true);
    setSelectedIds(new Set(tasks.map((t) => t.id)));
    setBulkMessage(null);
  }

  async function applyBulkSchedule() {
    if (bulkBusy || selectedOpen.length === 0) return;
    const startStored = fieldToStored(bulkStart, 'start');
    const dueStored = fieldToStored(bulkDue, 'due');
    const patch: Partial<Task> = {};
    if (bulkStart.date) {
      patch.dtstart_at = startStored.iso;
      patch.dtstart_all_day = startStored.allDay;
    }
    if (bulkDue.date) {
      patch.due_at = dueStored.iso;
      patch.due_all_day = dueStored.allDay;
    }
    if (Object.keys(patch).length === 0) {
      setBulkMessage('Choose a start or due date first; empty fields are left unchanged.');
      return;
    }
    setBulkBusy(true);
    setBulkMessage(null);
    const updatedIds = new Set<string>();
    for (const task of selectedOpen) {
      const row = await updateTask(task.id, patch);
      if (row) updatedIds.add(task.id);
    }
    const failed = selectedOpen.filter((task) => !updatedIds.has(task.id));
    setBulkBusy(false);
    setBulkMessage(`Updated ${updatedIds.size} of ${selectedOpen.length} task(s).${failed.length > 0 ? ' Failed tasks stay selected.' : ''}`);
    setSelectedIds(new Set(failed.map((task) => task.id)));
    if (failed.length === 0) setSelectMode(false);
    if (updatedIds.size > 0) {
      track('task.bulk_schedule');
      setBulkStart(EMPTY_FIELD);
      setBulkDue(EMPTY_FIELD);
    }
  }

  function statusBadge(task: Task) {
    const lifecycle = taskLifecycleStatus(task, nowDate);
    const title = lifecycle === 'carried'
      ? 'Due before today — carry over to today'
      : task.status === 'CANCELLED'
        ? 'CalDAV STATUS:CANCELLED (shown as failed)'
        : `CalDAV STATUS:${task.status}`;
    return <StatusBadge status={lifecycle} title={title} />;
  }

  function dueBadge(task: Task) {
    const badges = [];
    if (task.dtstart_at) {
      badges.push(
        <span key="start" className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
          starts {formatTaskWhen(task.dtstart_at, task.dtstart_all_day, 'start')}
        </span>,
      );
    }
    if (task.due_at) {
      const d = new Date(task.due_at);
      const overdue = task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && now > 0 && d.getTime() < now;
      badges.push(
        <span key="due" className={`rounded px-2 py-0.5 text-xs ${overdue ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>
          {overdue ? 'overdue · ' : ''}due {formatTaskWhen(task.due_at, task.due_all_day, 'due')}
        </span>,
      );
    }
    return badges.length > 0 ? <>{badges}</> : null;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Tasks</h1>
          <p className="text-sm text-gray-500">
            Promises and responsibilities (CalDAV/VTODO-shaped: UID, status, priority, due date, lists map to standard fields).
            Tasks overdue from earlier days show as <strong>carried</strong> and can be carried over to today or marked failed (VTODO <code>CANCELLED</code>).
            Link tasks to daily goals (many-to-many) or convert between them; marking a goal done completes its linked open tasks.{' '}
            Task ↔ event conversions are non-destructive (the task is archived with history under{' '}
            <Link href="/outcomes" className="underline">Outcomes &amp; capacity</Link>; events/evidence stay linked).{' '}
            Precedence dependencies (“Waiting for”) are distinct from decomposition and goal links; hard blockers gate
            derived ready/blocked state until a successful <code>COMPLETED</code> prerequisite, and export as RFC 9253{' '}
            <code>RELATED-TO;RELTYPE=DEPENDS-ON</code> / <code>FINISHTOSTART</code>. See{' '}
            <Link href="/load" className="underline">Day load &amp; clutter</Link> to see intense days and push/split overloaded clusters
            with dependency-aware previews.{' '}
            Track own vs delegated/machine time on each task, or feed runs via the Automation API.{' '}
            <Link href="/guide#tasks-goals" className="underline">Guide</Link> ·{' '}
            <Link href="/guide#task-dependencies" className="underline">Dependencies guide</Link> ·{' '}
            <Link href="/guide#task-time" className="underline">Time tracking guide</Link>.
            The traffic light on each task caps what share links show (green = full, yellow = shortened title + excerpt with task metadata stripped, red = busy).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="rounded border px-2 py-1 text-sm" value={filterList} onChange={(e) => setFilterList(e.target.value)}>
            <option value="">All lists</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <select
            className="rounded border px-2 py-1 text-sm"
            value={filterDependency}
            onChange={(e) => setFilterDependency(e.target.value as 'all' | 'ready' | 'blocked')}
            aria-label="Filter tasks by dependency readiness"
          >
            <option value="all">All readiness</option>
            <option value="ready">Ready ({readyOpenCount})</option>
            <option value="blocked">Blocked ({blockedOpenCount})</option>
          </select>
          <Button
            type="button"
            variant={selectMode ? 'danger' : 'ghost'}
            onClick={() => {
              setSelectMode((on) => !on);
              setSelectedIds(new Set());
              setBulkMessage(null);
            }}
            disabled={visible.length === 0 && !selectMode}
          >
            {selectMode ? 'Cancel selection' : 'Select tasks'}
          </Button>
          <TodayExport />
          <Button type="button" variant="ghost" onClick={exportAll} disabled={visible.length === 0}>Export visible (.ics)</Button>
          <Link href="/calendar/share" className="rounded bg-black px-3 py-2 text-sm font-medium text-white">Share / subscribe</Link>
        </div>
      </div>

      {(attachments.error || attachmentNotice.length > 0 || executionsApi.error) && (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" role="alert">
          {attachments.error && <p>{attachments.error}</p>}
          {executionsApi.error && <p>{executionsApi.error}</p>}
          {attachmentNotice.map((notice, i) => <p key={i}>{notice}</p>)}
        </div>
      )}

      <div id="scheduling" className="space-y-2 scroll-mt-4">
        {carriedOpen.length > 0 && (
          <section className="rounded border border-orange-300 bg-orange-50 p-3 space-y-2 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-orange-900">Carried over from previous days ({carriedOpen.length})</p>
                <p className="text-xs text-orange-800">
                  Open tasks whose due date is before today. Carry them over to today (keeping the time) or mark failed.
                </p>
              </div>
              <Button type="button" onClick={() => void carryOverAll(carriedOpen)} disabled={carryBusy}>
                {carryBusy ? 'Carrying over…' : 'Carry over all to today'}
              </Button>
            </div>
          </section>
        )}

        {(overdueOpen.length > 0 || missingDueOpen.length > 0) && (
          <section className="rounded border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-amber-900">Scheduling reminder</p>
                <p className="text-xs text-amber-800">
                  {overdueOpen.length} overdue
                  {overdueOpen.length > 0 && missingDueOpen.length > 0 ? ' · ' : ''}
                  {missingDueOpen.length > 0 ? `${missingDueOpen.length} open task(s) without a due date` : ''}
                  {' '}— assign a start and/or due date in bulk, or edit tasks individually.
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {overdueOpen.length > 0 && (
                  <Button type="button" variant="ghost" onClick={() => selectForScheduling(overdueOpen)}>Select overdue</Button>
                )}
                {missingDueOpen.length > 0 && (
                  <Button type="button" variant="ghost" onClick={() => selectForScheduling(missingDueOpen)}>Select missing due</Button>
                )}
                <Button type="button" onClick={() => selectForScheduling([...overdueOpen, ...missingDueOpen])}>Select all needing dates</Button>
              </div>
            </div>
          </section>
        )}

        {selectedOpen.length > 0 && (
          <section className="rounded border bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Bulk schedule ({selectedOpen.length} selected)</p>
              <Button type="button" variant="ghost" onClick={() => { setSelectedIds(new Set()); setSelectMode(false); setBulkMessage(null); }}>Done selecting</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DateTimeInput label="Start" value={bulkStart} onChange={setBulkStart} />
              <DateTimeInput label="Due (stop)" value={bulkDue} onChange={setBulkDue} />
              <Button
                type="button"
                onClick={() => void applyBulkSchedule()}
                disabled={bulkBusy || (!bulkStart.date && !bulkDue.date)}
              >
                {bulkBusy ? 'Applying…' : `Apply to ${selectedOpen.length}`}
              </Button>
            </div>
            <p className="text-xs text-gray-500">Only fields with a date are applied; leave a field empty (or use ×) to keep that task value unchanged.</p>
            {bulkMessage && <p className="text-xs text-gray-700">{bulkMessage}</p>}
          </section>
        )}
      </div>

      <TaskHistoryChart tasks={tasks} outcomes={outcomes} />

      <form onSubmit={onAdd} className="space-y-2 rounded border p-3">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New task or free-form note… (Shift+Enter for new line)"
          rows={2}
          disabled={submitting}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void onAdd(e);
            }
          }}
        />
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Description / notes (optional, becomes VTODO DESCRIPTION)"
          rows={2}
          disabled={submitting}
        />
        <StagedFilesPicker files={stagedFiles} onChange={setStagedFiles} disabled={submitting} />
        <div className="flex flex-wrap items-center gap-2">
          <DateTimeInput label="Start" value={start} onChange={setStart} />
          <DateTimeInput label="Due" value={due} onChange={setDue} />
          <select className="rounded border px-2 py-1 text-sm" value={priority} onChange={(e) => setPriority(Number(e.target.value))} title="RFC 5545 PRIORITY">
            {TASK_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select className="rounded border px-2 py-1 text-sm" value={listId} onChange={(e) => setListId(e.target.value)}>
            <option value="">No list</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <Button type="submit" disabled={submitting || !title.trim()}>Add</Button>
          <span className="text-xs text-gray-500">Ctrl/Cmd+Enter to add</span>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          className="rounded border px-2 py-1 text-sm"
          placeholder="New list / project name"
          value={newListName}
          onChange={(e) => setNewListName(e.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          disabled={!newListName.trim()}
          onClick={async () => { await createList(newListName); setNewListName(''); }}
        >
          + list
        </Button>
        <span className="text-xs text-gray-500">Lists become VTODO collections (CalDAV) / categories on export.</span>
      </div>

      <ul className="space-y-2">
        {visible.map((task) => {
          const isEditing = editingId === task.id;
          const linkedGoalLineages = linkedGoalLineagesForTask(task.id, links, goalLineageIndex);
          const linkedLineageIds = new Set(linkedGoalLineages.map((lineage) => lineage.id));
          const availableGoalOptions = availableGoalLineages(goalLineageIndex, linkedLineageIds);
          return (
            <li
              key={task.id}
              id={`task-${task.id}`}
              className={`scroll-mt-4 flex flex-wrap items-start gap-2 border rounded px-3 py-2 ${selectedIds.has(task.id) ? 'border-black bg-gray-50' : ''} ${highlightTaskId === task.id ? 'ring-2 ring-amber-400 ring-offset-1' : ''}`}
            >
              {selectMode && (
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selectedIds.has(task.id)}
                  onChange={() => toggleSelect(task.id)}
                  aria-label={`Select “${task.title}” for bulk scheduling`}
                  title="Select for bulk scheduling"
                />
              )}
              <input type="checkbox" className="mt-1" checked={task.status === 'COMPLETED'} onChange={() => void toggleDone(task)} aria-label={`Mark “${task.title}” done`} />
              {isEditing ? (
                <div className="flex-1 min-w-[240px] space-y-2">
                  <Textarea
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void saveEdit(task);
                      }
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    autoFocus
                  />
                  <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Notes" rows={2} />
                  <div className="flex flex-wrap items-center gap-2">
                    <DateTimeInput label="Start" value={editStart} onChange={setEditStart} />
                    <DateTimeInput label="Due" value={editDue} onChange={setEditDue} />
                    <select className="rounded border px-2 py-1 text-sm" value={editPriority} onChange={(e) => setEditPriority(Number(e.target.value))}>
                      {TASK_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                    <select className="rounded border px-2 py-1 text-sm" value={editStatus} onChange={(e) => setEditStatus(e.target.value as TaskStatus)}>
                      {TASK_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                    <select className="rounded border px-2 py-1 text-sm" value={editListId} onChange={(e) => setEditListId(e.target.value)}>
                      <option value="">No list</option>
                      {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>
                  <AttachmentSection
                    entity={{ type: 'task', id: task.id }}
                    attachments={attachments.attachmentsFor('task', task.id)}
                    onUpload={(files) => attachments.uploadMany({ type: 'task', id: task.id }, files)}
                    onDelete={attachments.remove}
                    quota={attachments.quota}
                    label={task.title}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => void saveEdit(task)}>Save</Button>
                    <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                    <Button type="button" variant="danger" className="ml-auto" onClick={() => { void removeTaskWithAttachments(task.id); setEditingId(null); }}>delete</Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex-1 min-w-[200px] space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="whitespace-pre-wrap break-words">{task.title}</span>
                      {task.priority > 0 && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{PRIORITY_LABEL[task.priority] ?? `P${task.priority}`}</span>}
                      {statusBadge(task)}
                      {(() => {
                        const dep = dependencySummaryById.get(task.id);
                        if (!dep) return null;
                        const activeIncoming = dep.incoming.filter((e) => e.active);
                        const activeOutgoing = dep.blocks;
                        return (
                          <>
                            {dep.blocked && (
                              <span
                                className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900"
                                title="Derived blocked state: waiting for hard prerequisite(s) to be successfully COMPLETED"
                              >
                                blocked · {dep.blocking.length} waiting
                              </span>
                            )}
                            {!dep.blocked && activeIncoming.some((e) => e.state !== 'satisfied') && (
                              <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700" title="Soft dependency waiting; advisory only">
                                waiting (soft)
                              </span>
                            )}
                            {!dep.blocked && activeIncoming.length > 0 && activeIncoming.every((e) => e.state === 'satisfied') && (
                              <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800" title="All hard prerequisites are successfully completed">
                                ready
                              </span>
                            )}
                            {activeOutgoing.length > 0 && (
                              <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600" title="Other tasks that depend on this one">
                                blocks {activeOutgoing.length}
                              </span>
                            )}
                          </>
                        );
                      })()}
                      {dueBadge(task)}
                      {listName(task.list_id) && <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{listName(task.list_id)}</span>}
                      {task.source_event_id && <span className="text-xs text-gray-400">from event</span>}
                    </div>
                    {task.notes && <p className="whitespace-pre-wrap break-words text-sm text-gray-600">{task.notes}</p>}
                    {(linkedGoalLineages.length > 0 || availableGoalOptions.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        {linkedGoalLineages.map((lineage) => {
                          const g = lineage.tip;
                          const carriedTimes = lineage.versions.length - 1;
                          return (
                            <span
                              key={lineage.id}
                              className="flex max-w-[280px] items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-gray-700"
                              title={`${g.date} · ${g.title}${carriedTimes > 0 ? ` · carried over ${carriedTimes}× (${lineage.versions.length} versions)` : ''}`}
                            >
                              <span className="truncate">goal: {g.title}</span>
                              {carriedTimes > 0 && (
                                <span className="shrink-0 text-[10px] text-orange-600">carried {carriedTimes}×</span>
                              )}
                              <button
                                type="button"
                                className="shrink-0 text-gray-400 hover:text-red-600"
                                aria-label={`Unlink goal ${g.title}`}
                                onClick={() => void unlinkTaskFromGoal(task.id, g.id)}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                        {availableGoalOptions.length > 0 && (
                          <LinkPicker
                            label="+ Link goal"
                            ariaLabel={`Link ${task.title} to a goal`}
                            placeholder="Search goals by title or date…"
                            items={availableGoalOptions.map((lineage) => {
                              const g = lineage.tip;
                              const carriedTimes = lineage.versions.length - 1;
                              return {
                                id: g.id,
                                label: g.title,
                                meta: carriedTimes > 0 ? `${g.date} · carried ${carriedTimes}×` : g.date,
                              };
                            })}
                            onPick={(goalId) => linkTaskToGoal(task.id, goalId)}
                          />
                        )}
                      </div>
                    )}
                    <p className="text-[11px] text-gray-400 font-mono break-all">{task.uid}</p>
                    <AttachmentSection
                      entity={{ type: 'task', id: task.id }}
                      attachments={attachments.attachmentsFor('task', task.id)}
                      onUpload={(files) => attachments.uploadMany({ type: 'task', id: task.id }, files)}
                      onDelete={attachments.remove}
                      quota={attachments.quota}
                      compact
                      label={task.title}
                    />
                  </div>
                  <TrafficLight
                    value={task.privacy ?? 'full'}
                    onChange={(privacy) => void updateTask(task.id, { privacy })}
                    label={`Task "${task.title.slice(0, 40)}" shared as`}
                  />
                  <Button type="button" variant="ghost" onClick={() => startEdit(task)}>edit</Button>
                  <Button type="button" variant="ghost" onClick={() => exportTask(task)}>export .ics</Button>
                  {taskLifecycleStatus(task, nowDate) === 'carried' && (
                    <Button type="button" variant="ghost" onClick={() => void carryOverTask(task)}>Carry over</Button>
                  )}
                  {task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && (
                    <Button type="button" variant="danger" onClick={() => void failTask(task)}>Failed</Button>
                  )}
                  {task.status !== 'NEEDS-ACTION' && (
                    <Button type="button" variant="ghost" onClick={() => void resetTask(task)}>Reset</Button>
                  )}
                  <Button type="button" variant="ghost" onClick={() => void onPromote(task)} disabled={convertingId === task.id}>
                    {convertingId === task.id ? 'Converting…' : 'Convert to today’s goal'}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => void moveTaskToEvent(task)} disabled={movingEventId === task.id} title="Create a linked calendar entry and archive this task (keeps notes, dates, privacy, attachments and outcome history)">
                    {movingEventId === task.id ? 'Converting…' : 'Convert to event'}
                  </Button>
                  <TaskDependencyPanel
                    task={task}
                    tasks={tasks}
                    dependencies={dependencies}
                    executionsByTask={executionsByTask}
                    onAdd={addDependency}
                    onUpdate={updateDependency}
                    onRemove={removeDependency}
                  />
                  <TaskExecutionPanel
                    taskId={task.id}
                    taskTitle={task.title}
                    executions={executionsByTask.get(task.id) ?? []}
                    onAdd={executionsApi.addExecution}
                    onFinish={executionsApi.finishExecution}
                    onUpdate={executionsApi.updateExecution}
                    onRemove={executionsApi.removeExecution}
                  />
                </>
              )}
            </li>
          );
        })}
        {visible.length === 0 && (
          <li className="text-gray-500 text-sm">
            {open.length === 0 ? 'No open tasks.' : 'No open tasks match the current filters.'}
          </li>
        )}
      </ul>

      {done.filter(matchesFilter).length > 0 && (
        <details className="space-y-2" open={doneOpen} onToggle={(e) => setDoneOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm text-gray-600">Done / failed ({done.filter(matchesFilter).length})</summary>
          <ul className="space-y-2 mt-2">
            {done.filter(matchesFilter).map((task) => (
              <li
                key={task.id}
                id={`task-${task.id}`}
                className={`scroll-mt-4 flex flex-wrap items-start gap-2 border rounded px-3 py-2 opacity-70 ${highlightTaskId === task.id ? 'ring-2 ring-amber-400 ring-offset-1' : ''}`}
              >
                <input type="checkbox" className="mt-1" checked={task.status === 'COMPLETED'} onChange={() => void toggleDone(task)} />
                <div className="flex-1 min-w-[200px] space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`whitespace-pre-wrap break-words ${task.status === 'COMPLETED' ? 'line-through' : ''}`}>{task.title}</span>
                    {statusBadge(task)}
                    {task.source_event_id && <span className="text-xs text-gray-400">from event</span>}
                    {task.closed_at && <span className="text-xs text-gray-400">closed {new Date(task.closed_at).toLocaleString()}</span>}
                  </div>
                  <OutcomeNoteEditor
                    key={`${task.id}:${task.outcome_note ?? ''}`}
                    initialNote={task.outcome_note}
                    onSave={async (note) => {
                      const saved = await updateTask(task.id, { outcome_note: note });
                      if (!saved) throw new Error('save failed');
                      track('task.outcome.note');
                    }}
                  />
                  <AttachmentSection
                    entity={{ type: 'task', id: task.id }}
                    attachments={attachments.attachmentsFor('task', task.id)}
                    onUpload={(files) => attachments.uploadMany({ type: 'task', id: task.id }, files)}
                    onDelete={attachments.remove}
                    quota={attachments.quota}
                    compact
                    label={task.title}
                  />
                </div>
                <Button type="button" variant="ghost" onClick={() => void resetTask(task)}>Reset</Button>
                <Button type="button" variant="ghost" onClick={() => exportTask(task)}>export .ics</Button>
                <Button type="button" variant="ghost" onClick={() => void moveTaskToEvent(task)} disabled={movingEventId === task.id} title="Create a linked calendar entry and archive this task (outcome history kept)">
                  {movingEventId === task.id ? 'Converting…' : 'Convert to event'}
                </Button>
                <Button type="button" variant="danger" onClick={() => void removeTaskWithAttachments(task.id)}>delete</Button>
                <TaskExecutionPanel
                  taskId={task.id}
                  taskTitle={task.title}
                  executions={executionsByTask.get(task.id) ?? []}
                  onAdd={executionsApi.addExecution}
                  onFinish={executionsApi.finishExecution}
                  onUpdate={executionsApi.updateExecution}
                  onRemove={executionsApi.removeExecution}
                />
              </li>
            ))}
          </ul>
        </details>
      )}

      <AutomationTokensCard />

      <details className="rounded border p-3 space-y-2">
        <summary className="cursor-pointer text-sm font-medium">Import tasks (.ics / VTODO)</summary>
        <p className="text-xs text-gray-500">
          Accepts any iCalendar file containing VTODO components (Nextcloud Tasks, Vikunja, Tasks.org, Reminders exports). Matching UIDs are skipped, so re-importing is safe.
        </p>
        <input
          type="file"
          accept=".ics,text/calendar"
          className="text-xs"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onImportFile(file);
            e.target.value = '';
          }}
        />
        <details className="text-xs">
          <summary className="cursor-pointer text-gray-600">…or paste iCalendar text</summary>
          <Textarea className="mt-2 font-mono text-xs" rows={6} value={pasteIcs} onChange={(e) => setPasteIcs(e.target.value)} placeholder="BEGIN:VCALENDAR…" />
          <Button type="button" variant="ghost" className="mt-2" onClick={parsePasted} disabled={!pasteIcs.trim()}>Parse</Button>
        </details>

        {importPreview && (
          <div className="space-y-2 rounded border bg-gray-50 p-2">
            <p className="text-sm">
              {importPreview.todos.length} VTODO(s) found in {importPreview.name}.
            </p>
            {importPreview.todos.length > 0 && (
              <ul className="max-h-40 space-y-1 overflow-auto text-xs">
                {importPreview.todos.slice(0, 20).map((t) => (
                  <li key={t.uid}>
                    <span className="text-gray-400">{t.uid.slice(0, 18)}…</span> {t.title}
                    {t.due && <span className="text-gray-500"> · due {new Date(t.due).toLocaleDateString()}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Button type="button" onClick={() => void confirmImport()} disabled={importPreview.todos.length === 0}>Import</Button>
              <Button type="button" variant="ghost" onClick={() => setImportPreview(null)}>Cancel</Button>
            </div>
          </div>
        )}
        {importResult && <p className="text-sm text-green-700">{importResult}</p>}
      </details>
    </div>
  );
}
