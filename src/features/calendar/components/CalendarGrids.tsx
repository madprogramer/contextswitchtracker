'use client';

import type { ReactNode } from 'react';
import { TrafficLight } from '@/components/ui/TrafficLight';
import type { EventKind, PrivacyLevel, ScheduleTask } from '@/lib/utils/schedule';
import { taskMilestones, type TaskMilestone } from '@/features/tasks/taskMilestones';
import { layoutDay, type CalItem } from '../calendarItems';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function milestoneDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function milestonesFor(task: ScheduleTask | undefined): TaskMilestone[] {
  if (!task) return [];
  return taskMilestones({
    created_at: task.createdAt,
    dtstart_at: task.dtstart,
    status: task.status,
    completed_at: task.completedAt,
    closed_at: task.closedAt,
    updated_at: task.updatedAt,
  });
}

function milestoneSummary(task: ScheduleTask | undefined): string {
  return milestonesFor(task)
    .map((m) => `${m.label} ${milestoneDate(m.at)}`)
    .join(' · ');
}

function milestoneTextClass(m: TaskMilestone) {
  if (m.outcome === 'success') return 'text-emerald-700';
  if (m.outcome === 'failed') return 'text-red-700';
  return 'text-gray-500';
}

/** Inline lifecycle milestones rendered on the Calendar task item (no separate day rows). */
function InlineMilestones({ task, showNote = false }: { task: ScheduleTask; showNote?: boolean }) {
  const milestones = milestonesFor(task);
  const note = task.outcomeNote?.trim();
  if (milestones.length === 0 && !note) return null;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
      {milestones.map((m) => (
        <span key={m.kind} className={milestoneTextClass(m)} title={`${m.label} ${new Date(m.at).toLocaleString()}`}>
          {m.outcome === 'success' ? '✓' : m.outcome === 'failed' ? '✕' : '•'} {m.label} {milestoneDate(m.at)}
        </span>
      ))}
      {note && showNote && <span className="text-gray-600 break-words">note: {note}</span>}
    </div>
  );
}

export type KindStyle = { box: string; dot: string; label: string };

export const KIND_STYLE: Record<CalItem['kind'], KindStyle> = {
  task: { box: 'bg-amber-50 border-amber-400 text-amber-950', dot: 'bg-amber-500', label: 'Task' },
  event: { box: 'bg-sky-50 border-sky-400 text-sky-950', dot: 'bg-sky-500', label: 'Event' },
  interruption: { box: 'bg-orange-50 border-orange-400 text-orange-950', dot: 'bg-orange-500', label: 'Interruption' },
  external: { box: 'bg-violet-50 border-violet-400 text-violet-950', dot: 'bg-violet-500', label: 'External' },
};

/** Calendar-entry category styles: timeline log, appointment and key date. */
export const EVENT_KIND_STYLE: Record<EventKind, KindStyle> = {
  log: KIND_STYLE.event,
  appointment: { box: 'bg-indigo-50 border-indigo-400 text-indigo-950', dot: 'bg-indigo-500', label: 'Appointment' },
  key_date: { box: 'bg-rose-50 border-rose-400 text-rose-950', dot: 'bg-rose-500', label: 'Key date' },
};

export function styleFor(item: CalItem): KindStyle {
  if (item.kind === 'event') return EVENT_KIND_STYLE[item.eventKind ?? 'log'];
  return KIND_STYLE[item.kind];
}

export function dayHeading(day: string) {
  const d = new Date(`${day}T00:00:00`);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`;
}

type CommonProps = {
  days: string[];
  byDay: Map<string, CalItem[]>;
  today: string;
  levelFor: (day: string) => PrivacyLevel;
  onDayLevel: (day: string, level: PrivacyLevel) => void;
  onSelect: (item: CalItem) => void;
  onToggleDone: (item: CalItem) => void;
  onNew: (date: string, time: string | null) => void;
};

type TaskTimeRenderer = (taskId: string, taskTitle: string, defaultExpanded?: boolean) => ReactNode;

function ItemLine({ item, onSelect, onToggleDone, renderTaskTime }: {
  item: CalItem;
  onSelect: (i: CalItem) => void;
  onToggleDone: (i: CalItem) => void;
  renderTaskTime?: TaskTimeRenderer;
}) {
  const style = styleFor(item);
  const task = item.kind === 'task' ? item.task : undefined;
  const milestoneTask = item.kind === 'task' ? item.task : item.linkedTask;
  const editable = item.kind === 'task' || item.kind === 'event';
  return (
    <li className="text-sm">
      <div className={`flex items-start gap-2 ${item.done ? 'opacity-50' : ''}`}>
        {item.kind === 'task' ? (
          <input type="checkbox" className="mt-1" checked={!!item.done} onChange={() => onToggleDone(item)} aria-label={`Mark “${item.title}” ${item.done ? 'not done' : 'done'}`} />
        ) : (
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${style.dot}`} title={style.label} />
        )}
        <span className="w-24 shrink-0 text-xs text-gray-500 pt-0.5">
          {item.allDay ? (item.label ?? 'all day') : `${item.label ? `${item.label} ` : ''}${hhmm(item.start)}`}
        </span>
        <button
          type="button"
          className={`flex-1 min-w-0 text-left break-words ${item.done ? 'line-through' : ''} ${editable ? 'hover:underline' : 'cursor-default'}`}
          onClick={() => onSelect(item)}
          title={item.kind === 'task' ? 'Edit task' : item.kind === 'event' ? `Edit ${style.label.toLowerCase()}` : style.label}
        >
          {item.kind === 'interruption' && <span className="text-xs text-orange-700">[Interruption] </span>}
          {item.kind === 'event' && item.eventKind === 'key_date' && <span className="text-xs text-rose-700">[Key date] </span>}
          {item.title}
          {item.recurrence && <span className="ml-1 text-xs text-sky-700" title={`Repeats ${item.recurrence}`}>↻</span>}
          {item.location && <span className="ml-1 text-xs text-gray-500">@ {item.location}</span>}
          {item.linkedEvent && (
            <span className="ml-1 rounded bg-sky-100 px-1 text-[10px] text-sky-800" title={`Linked timeline event: ${item.linkedEvent.title}`}>
              linked event
            </span>
          )}
          {item.linkedTask && (
            <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800" title={`Archived task: ${item.linkedTask.title} (outcome and provenance kept)`}>
              from task
            </span>
          )}
          {item.source && <span className="ml-1 text-xs text-violet-700">· {item.source}</span>}
          {item.conflicts && (
            <span className="ml-1 rounded bg-red-100 px-1 text-xs text-red-700" title={`Overlaps: ${item.conflicts.join(', ')}`}>
              clashes with {item.conflicts[0]}{item.conflicts.length > 1 ? ` +${item.conflicts.length - 1}` : ''}
            </span>
          )}
        </button>
        {item.task && <TrafficLight value={item.task.privacy ?? 'full'} label={item.title} />}
      </div>
      {milestoneTask && <div className="ml-6"><InlineMilestones task={milestoneTask} showNote /></div>}
      {task && renderTaskTime && (
        <div className="mt-1.5 ml-6">
          {renderTaskTime(task.id, task.title)}
        </div>
      )}
    </li>
  );
}

/** Day-by-day list; mobile friendly and the default view. */
export function AgendaList({ days, byDay, today, levelFor, onDayLevel, onSelect, onToggleDone, onNew, renderTaskTime }: CommonProps & { renderTaskTime?: TaskTimeRenderer }) {
  return (
    <ol className="space-y-3">
      {days.map((day) => {
        const items = byDay.get(day) ?? [];
        return (
          <li key={day} className={`rounded border p-2 ${day === today ? 'border-black' : ''}`}>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className={`text-sm ${day === today ? 'font-semibold' : 'font-medium'}`}>{day === today ? `Today · ${dayHeading(day)}` : dayHeading(day)}</span>
              <TrafficLight value={levelFor(day)} onChange={(l) => onDayLevel(day, l)} label={`${day} shared as`} />
              <button type="button" className="ml-auto text-xs underline" onClick={() => onNew(day, null)} title="New task, appointment or key date">+ new</button>
            </div>
            {items.length === 0 ? (
              <p className="text-xs text-gray-400">—</p>
            ) : (
              <ul className="space-y-1">
                {items.map((item) => <ItemLine key={item.key} item={item} onSelect={onSelect} onToggleDone={onToggleDone} renderTaskTime={renderTaskTime} />)}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export const HOUR_START = 6;
export const HOUR_END = 23;
const HOUR_PX = 44;

function topFor(d: Date) {
  const h = d.getHours() + d.getMinutes() / 60;
  return (Math.min(Math.max(h, HOUR_START), HOUR_END) - HOUR_START) * HOUR_PX;
}

/** 7-column time grid. Click an empty slot to add a task starting then. */
export function WeekGrid({ days, byDay, today, levelFor, onDayLevel, onSelect, onToggleDone, onNew }: CommonProps) {
  const hours = Array.from({ length: HOUR_END - HOUR_START }, (_, i) => HOUR_START + i);
  const height = (HOUR_END - HOUR_START) * HOUR_PX;
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[3rem_repeat(7,1fr)] border-b">
          <div />
          {days.map((day) => (
            <div key={day} className={`border-l px-1 py-1 text-xs ${day === today ? 'bg-gray-100 font-semibold' : ''}`}>
              <div className="flex items-center justify-between gap-1">
                <span>{dayHeading(day)}</span>
                <TrafficLight value={levelFor(day)} onChange={(l) => onDayLevel(day, l)} label={`${day} shared as`} />
              </div>
              <ul className="mt-1 space-y-0.5">
                {(byDay.get(day) ?? []).filter((i) => i.allDay).map((item) => {
                  const milestoneTask = item.kind === 'task' ? item.task : item.linkedTask;
                  const milestones = milestoneSummary(milestoneTask);
                  return (
                    <li key={item.key} className={`flex items-center gap-1 rounded border px-1 ${styleFor(item).box} ${item.done ? 'opacity-50 line-through' : ''}`}>
                      {item.kind === 'task' && (
                        <input type="checkbox" checked={!!item.done} onChange={() => onToggleDone(item)} aria-label={`Mark “${item.title}” done`} />
                      )}
                      <button
                        type="button"
                        className={`truncate text-left ${item.kind === 'task' || item.kind === 'event' ? 'hover:underline' : ''}`}
                        onClick={() => onSelect(item)}
                        title={`${item.location ? `${item.title} @ ${item.location}` : item.title}${item.linkedTask ? ' (from task)' : ''}${item.linkedEvent ? ' (linked event)' : ''}${milestones ? ` — ${milestones}` : ''}`}
                      >
                        {item.label ? `${item.label}: ` : ''}{item.title}{item.recurrence ? ' ↻' : ''}
                        {item.linkedTask && <span className="ml-1 text-[9px]">· from task</span>}
                        {item.linkedEvent && <span className="ml-1 text-[9px]">· linked event</span>}
                        {milestones && <span className="block truncate text-[9px] opacity-75">{milestones}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="mt-0.5 text-[11px] underline text-gray-500" onClick={() => onNew(day, null)}>+ all day</button>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[3rem_repeat(7,1fr)]">
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <div key={h} className="absolute right-1 text-[10px] text-gray-400" style={{ top: (h - HOUR_START) * HOUR_PX - 6 }}>{pad(h)}:00</div>
            ))}
          </div>
          {days.map((day) => (
            <div
              key={day}
              className={`relative border-l ${day === today ? 'bg-gray-50' : ''}`}
              style={{ height }}
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const minutes = Math.floor((y / HOUR_PX) * 2) * 30 + HOUR_START * 60;
                onNew(day, `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
              }}
              title="Click an empty slot to add a task"
            >
              {hours.map((h) => (
                <div key={h} className="pointer-events-none absolute left-0 right-0 border-t border-gray-100" style={{ top: (h - HOUR_START) * HOUR_PX }} />
              ))}
              {layoutDay(byDay.get(day) ?? []).map(({ item, lane, lanes }) => {
                const top = topFor(item.start);
                const bottom = topFor(item.end);
                const milestoneTask = item.kind === 'task' ? item.task : item.linkedTask;
                const milestones = milestoneSummary(milestoneTask);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onSelect(item)}
                    className={`absolute overflow-hidden rounded border px-1 text-left text-[11px] leading-tight ${styleFor(item).box} ${item.done ? 'opacity-50 line-through' : ''} ${item.conflicts ? 'ring-2 ring-red-500' : ''}`}
                    style={{
                      top,
                      height: Math.max(bottom - top, 18),
                      left: `calc(${(lane / lanes) * 100}% + 1px)`,
                      width: `calc(${100 / lanes}% - 2px)`,
                    }}
                    title={`${hhmm(item.start)} ${item.title}${item.location ? ` @ ${item.location}` : ''}${item.recurrence ? ` (repeats ${item.recurrence})` : ''}${item.source ? ` (${item.source})` : ''}${item.linkedTask ? ' (from task)' : ''}${item.linkedEvent ? ' (linked event)' : ''}${item.conflicts ? ` – clashes with ${item.conflicts.join(', ')}` : ''}${milestones ? ` — ${milestones}` : ''}`}
                  >
                    <span className="font-medium">{hhmm(item.start)}</span> {item.title}
                    {item.linkedTask && <span className="ml-1 text-[9px] opacity-80">· from task</span>}
                    {item.linkedEvent && <span className="ml-1 text-[9px] opacity-80">· linked event</span>}
                    {milestones && <span className="block truncate text-[9px] opacity-75">{milestones}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-gray-400">
          Items before {pad(HOUR_START)}:00 or after {HOUR_END}:00 are pinned to the edges. An event lasts until the next event (max 2 h, otherwise 30 min); interruptions until resolved (max 4 h, otherwise 15 min).
        </p>
      </div>
    </div>
  );
}
