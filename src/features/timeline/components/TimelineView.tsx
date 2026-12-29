'use client';

import { useCallback, useMemo, useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import { toLocalDateTimeInput, fromLocalDateTimeInput, formatDateTime, formatStamp } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Event, Interruption, Metric } from '../types';
import { useTimeline } from '../hooks/useTimeline';
import { useTags } from '@/features/tags/hooks/useTags';
import { useMetricDefinitions } from '@/features/metrics/hooks/useMetricDefinitions';
import { buildICS, downloadICS } from '@/lib/utils/ics';
import type { Tag } from '@/features/tags/types';
import { HeatmapView } from './HeatmapView';
import { MetricsView } from './MetricsView';
import Link from 'next/link';
import { TodayTasksPanel } from '@/features/tasks/components/TodayTasksPanel';
import { track } from '@/lib/telemetry/client';
import { usePageView } from '@/features/telemetry/usePageView';
import { AttachmentSection } from '@/features/attachments/components/AttachmentSection';
import { StagedFilesPicker } from '@/features/attachments/components/StagedFilesPicker';
import { useAttachments } from '@/features/attachments/hooks/useAttachments';
import { TodayExport } from '@/features/calendar/components/TodayExport';
import { EventQuickEdit } from '@/features/calendar/components/EventQuickEdit';
import { convertEventToTaskLink } from '@/features/calendar/conversion';
import { eventFromRow } from '@/lib/utils/schedule';
import { DelegationsView } from '@/features/executions/components/DelegationsView';

/**
 * Picks inline `#tags` out of free text (must start a word, so URL fragments
 * like `example.com#anchor` are ignored). Case-insensitive, de-duplicated.
 */
function parseHashTags(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)) {
    const name = match[1];
    if (!out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}

export function TimelineView() {
  usePageView('page.timeline');
  const supabase = createClient();
  const [range, setRange] = useState<DateRange>('today');
  const [view, setView] = useState<'feed' | 'heatmap' | 'metrics' | 'delegations'>('feed');
  const [sideTab, setSideTab] = useState<'interruptions' | 'metrics' | 'tasks'>('interruptions');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [metricName, setMetricName] = useState('');
  const [metricValue, setMetricValue] = useState('');
  const [metricRenameFrom, setMetricRenameFrom] = useState('');
  const [metricRenameTo, setMetricRenameTo] = useState('');

  const { entries, loading, recentMetrics, reload: reloadTimeline, addEvent, addInterruption, addMetric, removeEvent, removeMetric, updateEvent, updateInterruption, updateMetric, renameMetric } = useTimeline(range);
  const { tags, createTag, updateTag, attachTag, detachTag, tagsForEvents } = useTags();
  const { definitions: metricDefs } = useMetricDefinitions();

  // Global recent-first metric names (not limited to selected date range).
  const recentMetricNames = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const m of recentMetrics) { // already desc
      const k = m.name.trim().toLowerCase();
      if (!seen.has(k)) { seen.add(k); out.push(m.name); }
    }
    // include definitions not seen recently (taxonomy)
    for (const d of metricDefs) {
      const k = d.name.trim().toLowerCase();
      if (!seen.has(k)) { seen.add(k); out.push(d.name); }
    }
    return out;
  }, [recentMetrics, metricDefs]);

  const metricDefByLower = useMemo(() => {
    const m: Record<string, { category: string | null }> = {};
    for (const d of metricDefs) m[d.name.trim().toLowerCase()] = d;
    return m;
  }, [metricDefs]);

  const groupedMetricNames = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const n of recentMetricNames) {
      const cat = metricDefByLower[n.trim().toLowerCase()]?.category?.trim() || 'Uncategorized';
      (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(n);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      if (a[0] === 'Uncategorized') return 1;
      if (b[0] === 'Uncategorized') return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [recentMetricNames, metricDefByLower]);

  const lastMetricValue = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const m of recentMetrics) {
      if (!(m.name in map)) map[m.name] = m.value;
    }
    return map;
  }, [recentMetrics]);

  function applyPreset(name: string) {
    setMetricName(name);
    const v = lastMetricValue[name];
    if (v != null && metricValue.trim() === '') setMetricValue(String(v));
  }

  const [eventTagMap, setEventTagMap] = useState<Record<string, Tag[]>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set());
  const [pendingTagIds, setPendingTagIds] = useState<Set<string>>(new Set());
  const [textFilter, setTextFilter] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [newTagCategory, setNewTagCategory] = useState('');
  const [editingTagCats, setEditingTagCats] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOccurredAt, setEditOccurredAt] = useState('');
  const [editMetricName, setEditMetricName] = useState('');
  const [editMetricValue, setEditMetricValue] = useState('');

  const [exportFormat, setExportFormat] = useState<'markdown' | 'text'>('markdown');
  const [exportedText, setExportedText] = useState('');
  const [showExport, setShowExport] = useState(false);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [linkedTasks, setLinkedTasks] = useState<Record<string, { id: string; title: string; status: string }[]>>({});
  const attachments = useAttachments();
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string[]>([]);

  const loadLinkedTasks = useCallback(async () => {
    const { data } = await supabase
      .from('tasks')
      .select('id,title,status,source_event_id')
      .not('source_event_id', 'is', null)
      .limit(2000);
    const map: Record<string, { id: string; title: string; status: string }[]> = {};
    for (const row of (data ?? []) as { id: string; title: string; status: string; source_event_id: string | null }[]) {
      if (!row.source_event_id) continue;
      (map[row.source_event_id] ??= []).push({ id: row.id, title: row.title, status: row.status });
    }
    setLinkedTasks(map);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch linked task provenance after mount
    void loadLinkedTasks();
  }, [loadLinkedTasks]);

  const eventEntries = useMemo(() => {
    const query = textFilter.trim().toLowerCase();
    return entries.filter((e) => {
      if (e.kind !== 'event') return false;
      if (tagFilter.size > 0) {
        const t = eventTagMap[e.item.id] ?? [];
        if (!t.some((tag) => tagFilter.has(tag.id))) return false;
      }
      if (query) {
        const ev = e.item as Event;
        const haystack = `${ev.title}\n${ev.notes ?? ''}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [entries, tagFilter, textFilter, eventTagMap]);
  const interruptionEntries = useMemo(() => entries.filter((e) => e.kind === 'interruption'), [entries]);
  const metricEntries = useMemo(() => recentMetrics.map((m) => ({ kind: 'metric' as const, at: m.recorded_at, item: m })), [recentMetrics]);

  // Load tags for current events
  useEffect(() => {
    const eventIds = entries.filter((e) => e.kind === 'event').map((e) => e.item.id);
    void tagsForEvents(eventIds).then(setEventTagMap);
  }, [entries, tagsForEvents]);

  function startEdit(key: string, item: { title?: string; name?: string; value?: number | null; occurred_at?: string; recorded_at?: string }) {
    setEditingKey(key);
    setEditTitle(item.title ?? '');
    setEditMetricName(item.name ?? '');
    setEditMetricValue(item.value != null ? String(item.value) : '');
    const at = item.occurred_at ?? item.recorded_at ?? '';
    setEditOccurredAt(at ? toLocalDateTimeInput(at) : '');
  }

  async function saveEdit(kind: 'event' | 'interruption' | 'metric', id: string) {
    const iso = fromLocalDateTimeInput(editOccurredAt);
    if (kind === 'metric') {
      if (!editMetricName.trim() || editMetricValue.trim() === '') return;
      await updateMetric(id, editMetricName, parseFloat(editMetricValue), iso);
    } else {
      if (!editTitle.trim()) return;
      if (kind === 'event') await updateEvent(id, editTitle, iso);
      else await updateInterruption(id, editTitle, iso);
    }
    setEditingKey(null);
  }

  async function handleEvent() {
    if (submitting || !text.trim()) return;
    setSubmitting(true);
    const saved = text;
    setText('');
    const event = await addEvent(saved);
    if (event) {
      await applyTagsToNewEvent(event, saved);
      track('timeline.event.create');
      if (stagedFiles.length > 0) {
        const errs = await attachments.uploadMany({ type: 'event', id: event.id }, stagedFiles);
        setStagedFiles([]);
        setAttachmentNotice(errs);
      }
    }
    setSubmitting(false);
  }

  async function handleRemoveEvent(id: string) {
    const errs = await attachments.removeForEntity({ type: 'event', id });
    if (errs.length > 0) {
      setAttachmentNotice(errs);
      return;
    }
    await removeEvent(id);
    track('calendar.event.delete');
  }

  /** Tags picked above + inline #tokens (auto-created when new). */
  async function applyTagsToNewEvent(event: Event, rawText: string) {
    const resolved: Tag[] = [];
    const seen = new Set<string>();

    for (const id of pendingTagIds) {
      const t = tags.find((x) => x.id === id);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        resolved.push(t);
      }
    }

    for (const token of parseHashTags(rawText)) {
      const existing = tags.find((t) => t.name.toLowerCase() === token.toLowerCase());
      if (existing) {
        if (!seen.has(existing.id)) {
          seen.add(existing.id);
          resolved.push(existing);
        }
        continue;
      }
      const created = await createTag(token);
      if (created && !seen.has(created.id)) {
        seen.add(created.id);
        resolved.push(created);
      }
    }

    for (const t of resolved) await attachTag(event.id, t.id);
    if (resolved.length > 0) {
      setEventTagMap((prev) => ({ ...prev, [event.id]: resolved }));
    }
    if (pendingTagIds.size > 0) setPendingTagIds(new Set());
  }

  async function handleInterruption() {
    if (submitting || !text.trim()) return;
    setSubmitting(true);
    const saved = text;
    setText('');
    await addInterruption(saved);
    track('timeline.interruption.create');
    setSubmitting(false);
  }

  async function handleMetric() {
    if (submitting || !metricName.trim() || !metricValue.trim()) return;
    setSubmitting(true);
    const name = metricName.trim();
    const value = parseFloat(metricValue);
    setMetricValue(''); // keep name for quick re-logging
    await addMetric(name, value);
    track('timeline.metric.log');
    setSubmitting(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (submitting) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.shiftKey) {
      e.preventDefault();
      void handleMetric();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void handleInterruption();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleEvent();
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleTagFilter(tagId: string) {
    setTagFilter((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  function togglePendingTag(tagId: string) {
    setPendingTagIds((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  }

  async function handleCreateTag() {
    if (!newTagName.trim()) return;
    const created = await createTag(newTagName.trim(), undefined, newTagCategory.trim() || undefined);
    if (created) track('timeline.tag.create');
    setNewTagName('');
    setNewTagCategory('');
  }

  async function handleAttachTag(eventId: string, tagId: string) {
    await attachTag(eventId, tagId);
    const updated = await tagsForEvents([eventId]);
    setEventTagMap((prev) => ({ ...prev, ...updated }));
  }

  async function handleDetachTag(eventId: string, tagId: string) {
    await detachTag(eventId, tagId);
    const updated = await tagsForEvents([eventId]);
    setEventTagMap((prev) => ({ ...prev, ...updated }));
  }

  /**
   * Non-destructive event → task conversion: creates a linked task (with
   * inferred list suggestion from its tags) and keeps this timeline entry,
   * its tags and its attachments as evidence.
   */
  async function handleMoveEventToTask(event: Event) {
    if (movingTaskId) return;
    setMovingTaskId(event.id);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setMovingTaskId(null); return; }
    const scheduleEvent = eventFromRow(event as unknown as Record<string, unknown>, 'event');
    const res = await convertEventToTaskLink(supabase, userData.user.id, scheduleEvent, attachments);
    if (res.error) {
      setAttachmentNotice([`Could not create linked task: ${res.error}`]);
      setMovingTaskId(null);
      return;
    }
    setAttachmentNotice([res.listId ? 'Created linked task (list suggested from event tags); event kept as evidence.' : 'Created linked task; event kept as evidence.']);
    track('event.convert_to_task');
    await loadLinkedTasks();
    setMovingTaskId(null);
  }

  function generateExport() {
    const selected = entries
      .filter((e) => e.kind === 'event' && selectedIds.has(e.item.id))
      .sort((a, b) => (a.at > b.at ? 1 : -1));
    let out = '';
    if (exportFormat === 'markdown') {
      out = selected
        .map((e) => {
          const t = eventTagMap[e.item.id] ?? [];
          const tagStr = t.length ? ' ' + t.map((x) => `#${x.name}`).join(' ') : '';
          const noteText = (e.item as Event).notes;
          const notes = noteText
            ? '\n' + noteText.split('\n').map((line) => `  > ${line}`).join('\n')
            : '';
          return `- **${formatStamp(e.at)}** ${(e.item as Event).title}${tagStr}${notes}`;
        })
        .join('\n');
    } else {
      out = selected
        .map((e) => {
          const t = eventTagMap[e.item.id] ?? [];
          const tagStr = t.length ? ` [${t.map((x) => x.name).join(', ')}]` : '';
          const noteText = (e.item as Event).notes;
          const notes = noteText
            ? '\n' + noteText.split('\n').map((line) => `    ${line}`).join('\n')
            : '';
          return `${formatStamp(e.at)} ${(e.item as Event).title}${tagStr}${notes}`;
        })
        .join('\n');
    }
    setExportedText(out);
    setShowExport(true);
    track('timeline.export_selected');
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline</h1>
        <div className="flex flex-wrap items-center gap-2">
          <TodayExport />
          <div className="flex rounded border overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => { setView('feed'); }}
              className={`px-3 py-1 ${view === 'feed' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Feed
            </button>
            <button
              type="button"
              onClick={() => { setView('heatmap'); track('timeline.heatmap.view'); }}
              className={`px-3 py-1 ${view === 'heatmap' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Heatmap
            </button>
            <button
              type="button"
              onClick={() => { setView('metrics'); track('timeline.metrics.view'); }}
              className={`px-3 py-1 ${view === 'metrics' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Metrics
            </button>
            <button
              type="button"
              onClick={() => { setView('delegations'); track('timeline.delegations.view'); }}
              className={`px-3 py-1 ${view === 'delegations' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Delegations
            </button>
          </div>
          {view !== 'metrics' && <DateRangeButtons value={range} onChange={setRange} />}
        </div>
      </div>

      {view === 'heatmap' && <HeatmapView range={range} />}
      {view === 'metrics' && <MetricsView />}
      {view === 'delegations' && <DelegationsView range={range} />}
      {view === 'feed' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">Filter tags:</span>
                <Button type="button" variant="ghost" onClick={() => setEditingTagCats((v) => !v)}>{editingTagCats ? 'Done' : 'Edit tags'}</Button>
                {tagFilter.size > 0 && (
                  <Button type="button" variant="ghost" onClick={() => setTagFilter(new Set())}>Clear filter</Button>
                )}
              </div>
              {(() => {
                const groups = new Map<string, Tag[]>();
                for (const t of tags) {
                  const cat = t.category?.trim() || 'Uncategorized';
                  (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(t);
                }
                return Array.from(groups.entries()).map(([cat, items]) => (
                  <div key={cat} className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-500 w-24 shrink-0">{cat}</span>
                    {items.map((t) => (
                      editingTagCats ? (
                        <div key={t.id} className="flex items-center gap-1 text-xs border rounded px-2 py-1 bg-white">
                          <input
                            className="w-24 rounded border px-1 py-0.5 text-xs"
                            placeholder="name"
                            defaultValue={t.name}
                            onBlur={(e) => {
                              const name = e.target.value.trim();
                              if (name && name !== t.name) void updateTag(t.id, { name });
                            }}
                          />
                          <input
                            className="w-24 rounded border px-1 py-0.5 text-xs"
                            placeholder="category"
                            defaultValue={t.category ?? ''}
                            onBlur={(e) => {
                              const cat = e.target.value.trim() || null;
                              if (cat !== (t.category ?? null)) void updateTag(t.id, { category: cat });
                            }}
                          />
                        </div>
                      ) : (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleTagFilter(t.id)}
                          className={`rounded px-2 py-1 text-xs border ${
                            tagFilter.has(t.id) ? 'bg-black text-white' : 'bg-white text-black'
                          }`}
                        >
                          {t.name}
                        </button>
                      )
                    ))}
                  </div>
                ));
              })()}
              <div className="flex flex-wrap items-center gap-2">
                <input value={newTagName} onChange={(e) => setNewTagName(e.target.value)} placeholder="New tag" className="rounded border px-2 py-1 text-sm" />
                <input value={newTagCategory} onChange={(e) => setNewTagCategory(e.target.value)} placeholder="Category (optional)" className="rounded border px-2 py-1 text-sm" list="tag-categories" />
                <datalist id="tag-categories">
                  {Array.from(new Set(tags.map((t) => t.category).filter(Boolean) as string[])).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <Button type="button" onClick={handleCreateTag}>+ tag</Button>
              </div>
            </div>

            {(attachments.error || attachmentNotice.length > 0) && (
              <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" role="alert">
                {attachments.error && <p>{attachments.error}</p>}
                {attachmentNotice.map((notice, i) => <p key={i}>{notice}</p>)}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={submitting}
                placeholder="Type here… Enter = event, Ctrl/Cmd+Enter = interruption, Shift+Enter = new line. Use #tag to tag it."
              />
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-gray-500 mr-1">Tag next event:</span>
                {tags.length === 0 && (
                  <span className="text-xs text-gray-400">no tags yet — type #tag in the text to create one</span>
                )}
                {tags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => togglePendingTag(t.id)}
                    title={t.category ?? undefined}
                    className={`rounded border px-2 py-0.5 text-xs ${pendingTagIds.has(t.id) ? 'bg-black text-white' : 'bg-white'}`}
                  >
                    {t.name}
                  </button>
                ))}
                {pendingTagIds.size > 0 && (
                  <button type="button" onClick={() => setPendingTagIds(new Set())} className="text-xs underline text-gray-500">
                    clear
                  </button>
                )}
              </div>
              <StagedFilesPicker files={stagedFiles} onChange={setStagedFiles} disabled={submitting} />
              <div className="flex gap-2">
                <Button type="button" onClick={handleEvent} disabled={submitting || !text.trim()}>Add event (Enter)</Button>
                <Button type="button" variant="ghost" onClick={handleInterruption} disabled={submitting || !text.trim()}>Add interruption (Ctrl/Cmd+Enter)</Button>
              </div>
              <p className="text-xs text-gray-500">Shortcuts: Enter = event · Ctrl/Cmd+Enter = interruption · Ctrl/Cmd+Shift+Enter = metric · Shift+Enter = new line. Selected tags and any <code>#tag</code> in the text are attached to the new event.</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded border bg-gray-50 p-2">
              <input
                className="flex-1 min-w-[160px] rounded border px-2 py-1 text-sm"
                placeholder="Filter events by text…"
                value={textFilter}
                onChange={(e) => setTextFilter(e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                disabled={eventEntries.length === 0}
                onClick={() => setSelectedIds(new Set(eventEntries.map((e) => e.item.id)))}
              >
                Select all ({eventEntries.length})
              </Button>
              <Button type="button" variant="ghost" disabled={selectedIds.size === 0} onClick={() => setSelectedIds(new Set())}>
                Clear selection
              </Button>
              <span className="text-xs text-gray-500">{selectedIds.size} selected</span>
            </div>

            <ul className="space-y-2">
              {eventEntries.map((entry) => {
                const key = `${entry.kind}-${entry.item.id}`;
                const isEditing = editingKey === key;
                if (isEditing) {
                  const event = eventFromRow(entry.item as unknown as Record<string, unknown>, 'event');
                  return (
                    <li key={key} className="border rounded p-2 space-y-2">
                      <EventQuickEdit
                        event={event}
                        onClose={() => setEditingKey(null)}
                        onSaved={() => { setEditingKey(null); void reloadTimeline(); }}
                        onDelete={() => handleRemoveEvent(event.id)}
                        onMoveToTask={() => handleMoveEventToTask(entry.item as Event)}
                        attachments={(
                          <AttachmentSection
                            entity={{ type: 'event', id: event.id }}
                            attachments={attachments.attachmentsFor('event', event.id)}
                            onUpload={(files) => attachments.uploadMany({ type: 'event', id: event.id }, files)}
                            onDelete={attachments.remove}
                            quota={attachments.quota}
                            compact
                            label={event.title}
                          />
                        )}
                      />
                    </li>
                  );
                }
                const tagsForEvent = eventTagMap[entry.item.id] ?? [];
                const linkedForEvent = linkedTasks[entry.item.id] ?? [];
                const fromTask = (entry.item as Event).source_task_id;
                return (
                  <li key={key} className={`flex flex-wrap items-center gap-2 border-l-2 pl-2 ${linkedForEvent.length > 0 ? 'border-emerald-600' : 'border-black'}`}>
                    <input type="checkbox" checked={selectedIds.has(entry.item.id)} onChange={() => toggleSelect(entry.item.id)} />
                    <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
                    <span className="whitespace-pre-wrap break-words">{(entry.item as Event).title}</span>
                    {linkedForEvent.length > 0 && (
                      <span
                        className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] text-emerald-800"
                        title={`Linked task(s) from this evidence: ${linkedForEvent.map((t) => t.title).join(', ')}`}
                      >
                        promoted → task ({linkedForEvent.map((t) => t.title).join(', ')})
                      </span>
                    )}
                    {fromTask && (
                      <Link href="/outcomes" className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800" title="Converted from a task; task history lives under Outcomes & capacity">
                        from task
                      </Link>
                    )}
                    <div className="flex flex-wrap items-center gap-1">
                      {tagsForEvent.map((t) => (
                        <span key={t.id} className="rounded bg-gray-200 px-2 py-0.5 text-xs flex items-center gap-1">
                          {t.name}
                          <button type="button" onClick={() => handleDetachTag(entry.item.id, t.id)} className="text-gray-500 hover:text-black">×</button>
                        </span>
                      ))}
                      <select
                        className="rounded border px-1 py-0.5 text-xs"
                        value=""
                        onChange={(e) => { if (e.target.value) handleAttachTag(entry.item.id, e.target.value); }}
                      >
                        <option value="">+ tag</option>
                        {(() => {
                          const available = tags.filter((t) => !tagsForEvent.some((x) => x.id === t.id));
                          const groups = new Map<string, Tag[]>();
                          for (const t of available) {
                            const cat = t.category?.trim() || 'Uncategorized';
                            (groups.get(cat) ?? groups.set(cat, []).get(cat)!).push(t);
                          }
                          const entries = Array.from(groups.entries());
                          if (entries.length <= 1) return available.map((t) => <option key={t.id} value={t.id}>{t.name}</option>);
                          return entries.map(([cat, items]) => (
                            <optgroup key={cat} label={cat}>
                              {items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                            </optgroup>
                          ));
                        })()}
                      </select>
                    </div>
                    <Button variant="ghost" onClick={() => void handleMoveEventToTask(entry.item as Event)} disabled={movingTaskId === entry.item.id} className="ml-auto" title="Create a linked task from this entry (keeps the event, tags and attachments as evidence)">
                      {movingTaskId === entry.item.id ? 'Creating…' : linkedForEvent.length > 0 ? 'Add another linked task' : 'Create linked task'}
                    </Button>
                    <Button variant="ghost" onClick={() => {
                      const e = entry.item as Event;
                      const tagsForEvent = eventTagMap[e.id] ?? [];
                      const desc = [e.notes, tagsForEvent.length ? `Tags: ${tagsForEvent.map((t) => t.name).join(', ')}` : null].filter(Boolean).join('\n');
                      downloadICS(`cst-event-${e.id.slice(0, 8)}`, buildICS({
                        uid: `cst-event-${e.id}@contextswitchtracker`,
                        title: e.title,
                        description: desc || null,
                        start: e.occurred_at,
                        end: e.ends_at ?? (e.all_day ? null : new Date(new Date(e.occurred_at).getTime() + 30 * 60 * 1000).toISOString()),
                        allDay: e.all_day,
                        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
                        location: e.location,
                        recurrence: e.recurrence,
                      }));
                    }}>export .ics</Button>
                    <Button variant="ghost" onClick={() => startEdit(key, entry.item as { title?: string; name?: string; value?: number | null; occurred_at?: string; recorded_at?: string })}>edit</Button>
                    <Button variant="danger" onClick={() => void handleRemoveEvent(entry.item.id)}>delete</Button>
                    <div className="basis-full">
                      <AttachmentSection
                        entity={{ type: 'event', id: entry.item.id }}
                        attachments={attachments.attachmentsFor('event', entry.item.id)}
                        onUpload={(files) => attachments.uploadMany({ type: 'event', id: entry.item.id }, files)}
                        onDelete={attachments.remove}
                        quota={attachments.quota}
                        compact
                        label={(entry.item as Event).title}
                      />
                    </div>
                  </li>
                );
              })}
              {eventEntries.length === 0 && <li className="text-gray-500">No events.</li>}
            </ul>

            <div className="rounded border p-3 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium">Export selected ({selectedIds.size})</span>
                <select value={exportFormat} onChange={(e) => setExportFormat(e.target.value as 'markdown' | 'text')} className="rounded border px-2 py-1 text-sm">
                  <option value="markdown">Markdown</option>
                  <option value="text">Plain text</option>
                </select>
                <Button type="button" onClick={generateExport} disabled={selectedIds.size === 0}>Generate</Button>
                {showExport && <Button type="button" variant="ghost" onClick={() => { navigator.clipboard.writeText(exportedText); }}>Copy</Button>}
              </div>
              {showExport && <Textarea value={exportedText} onChange={(e) => setExportedText(e.target.value)} rows={8} />}
            </div>
          </div>

          <aside className="space-y-3 rounded border p-3 bg-gray-50 h-fit">
            <div className="flex gap-2">
              <button type="button" onClick={() => setSideTab('interruptions')} className={`rounded px-2 py-1 text-xs border ${sideTab === 'interruptions' ? 'bg-black text-white' : 'bg-white'}`}>Interruptions</button>
              <button type="button" onClick={() => setSideTab('metrics')} className={`rounded px-2 py-1 text-xs border ${sideTab === 'metrics' ? 'bg-black text-white' : 'bg-white'}`}>Metrics</button>
              <button type="button" onClick={() => setSideTab('tasks')} className={`rounded px-2 py-1 text-xs border ${sideTab === 'tasks' ? 'bg-black text-white' : 'bg-white'}`}>Tasks today</button>
            </div>

            {sideTab === 'tasks' && <TodayTasksPanel />}

            {sideTab === 'interruptions' && (
              <div className="space-y-2">
                <p className="text-xs text-gray-500">Log interruptions here, or use Ctrl/Cmd+Enter in the main input.</p>
                <ul className="space-y-2">
                  {interruptionEntries.map((entry) => {
                    const key = `${entry.kind}-${entry.item.id}`;
                    const isEditing = editingKey === key;
                    if (isEditing) {
                      return (
                        <li key={key} className="border rounded p-2 space-y-2 bg-white">
                          <Textarea value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                          <input type="datetime-local" value={editOccurredAt} onChange={(e) => setEditOccurredAt(e.target.value)} className="rounded border px-3 py-2 text-sm w-full" />
                          <div className="flex gap-2">
                            <Button type="button" onClick={() => saveEdit(entry.kind, entry.item.id)}>Save</Button>
                            <Button type="button" variant="ghost" onClick={() => setEditingKey(null)}>Cancel</Button>
                          </div>
                        </li>
                      );
                    }
                    return (
                      <li key={key} className="flex flex-wrap items-center gap-2 border-l-2 border-orange-500 pl-2 text-sm">
                        <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
                        <span className="whitespace-pre-wrap break-words">{(entry.item as Interruption).title}</span>
                        {(entry.item as Interruption).resolved_at ? <span className="text-xs text-orange-600">(resolved)</span> : null}
                        <Button variant="ghost" onClick={() => {
                          const i = entry.item as Interruption;
                          downloadICS(`cst-interruption-${i.id.slice(0, 8)}`, buildICS({
                            uid: `cst-interruption-${i.id}@contextswitchtracker`,
                            title: `[Interruption] ${i.title}`,
                            description: i.notes ?? null,
                            start: i.occurred_at,
                            end: new Date(new Date(i.occurred_at).getTime() + 15 * 60 * 1000).toISOString(),
                          }));
                        }} className="ml-auto">export .ics</Button>
                        <Button variant="ghost" onClick={() => startEdit(key, entry.item as { title?: string; name?: string; value?: number | null; occurred_at?: string; recorded_at?: string })}>edit</Button>
                      </li>
                    );
                  })}
                  {interruptionEntries.length === 0 && <li className="text-gray-500 text-sm">No interruptions.</li>}
                </ul>
              </div>
            )}

            {sideTab === 'metrics' && (
              <div className="space-y-2">
                {recentMetricNames.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-xs text-gray-500">Quick (recent, by taxonomy):</span>
                    {groupedMetricNames.map(([cat, items]) => (
                      <div key={cat} className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-gray-400 w-20 shrink-0 truncate" title={cat}>{cat}</span>
                        {items.slice(0, 8).map((name) => (
                          <button key={name} type="button" onClick={() => applyPreset(name)} className={`rounded border px-2 py-0.5 text-xs hover:bg-gray-100 ${metricName === name ? 'bg-black text-white' : 'bg-white'}`} title={lastMetricValue[name] != null ? `Last: ${lastMetricValue[name]}` : undefined}>
                            {name}{lastMetricValue[name] != null ? <span className="ml-1 opacity-70">{lastMetricValue[name]}</span> : null}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 flex-wrap">
                  <input list="metric-name-suggestions" value={metricName} onChange={(e) => setMetricName(e.target.value)} placeholder="Metric name" className="flex-1 min-w-[100px] rounded border px-2 py-1 text-sm" disabled={submitting} />
                  <datalist id="metric-name-suggestions">
                    {recentMetricNames.map((n) => <option key={n} value={n} />)}
                  </datalist>
                  <input type="number" step="any" value={metricValue} onChange={(e) => setMetricValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleMetric(); } }} placeholder="Value" className="w-20 rounded border px-2 py-1 text-sm" disabled={submitting} />
                  <Button type="button" onClick={handleMetric} disabled={submitting || !metricName.trim() || !metricValue.trim()}>Log</Button>
                </div>
                <p className="text-xs text-gray-400">Name stays after logging for quick re-entry. Recent names are global.</p>
                <details className="text-xs">
                  <summary className="cursor-pointer text-gray-500">Rename metric</summary>
                  <div className="flex gap-2 flex-wrap mt-2">
                    <select className="rounded border px-2 py-1 text-xs" value={metricRenameFrom} onChange={(e) => setMetricRenameFrom(e.target.value)}>
                      <option value="">Select metric…</option>
                      {recentMetricNames.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <input className="rounded border px-2 py-1 text-xs flex-1 min-w-[80px]" placeholder="New name" value={metricRenameTo} onChange={(e) => setMetricRenameTo(e.target.value)} />
                    <Button type="button" variant="ghost" onClick={async () => { await renameMetric(metricRenameFrom, metricRenameTo); setMetricRenameFrom(''); setMetricRenameTo(''); }} disabled={!metricRenameFrom || !metricRenameTo.trim()}>Rename</Button>
                  </div>
                </details>
                <ul className="space-y-2">
                  {metricEntries.map((entry) => {
                    const key = `${entry.kind}-${entry.item.id}`;
                    const isEditing = editingKey === key;
                    if (isEditing) {
                      return (
                        <li key={key} className="border rounded p-2 space-y-2 bg-white">
                          <div className="flex gap-2 flex-wrap">
                            <input value={editMetricName} onChange={(e) => setEditMetricName(e.target.value)} placeholder="Metric name" className="flex-1 rounded border px-2 py-1 text-sm" />
                            <input type="number" value={editMetricValue} onChange={(e) => setEditMetricValue(e.target.value)} placeholder="Value" className="w-20 rounded border px-2 py-1 text-sm" />
                          </div>
                          <input type="datetime-local" value={editOccurredAt} onChange={(e) => setEditOccurredAt(e.target.value)} className="rounded border px-2 py-1 text-sm w-full" />
                          <div className="flex gap-2">
                            <Button type="button" onClick={() => saveEdit(entry.kind, entry.item.id)}>Save</Button>
                            <Button type="button" variant="ghost" onClick={() => setEditingKey(null)}>Cancel</Button>
                          </div>
                        </li>
                      );
                    }
                    return (
                      <li key={key} className="flex flex-wrap items-center gap-2 border-l-2 border-blue-500 pl-2 text-sm">
                        <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
                        <span>{(entry.item as Metric).name}: {(entry.item as Metric).value}</span>
                        {metricDefByLower[(entry.item as Metric).name.trim().toLowerCase()]?.category && (
                          <span className="text-[10px] rounded bg-gray-100 px-1.5 py-0.5 text-gray-500">{metricDefByLower[(entry.item as Metric).name.trim().toLowerCase()]?.category}</span>
                        )}
                        <Button variant="ghost" onClick={() => startEdit(key, entry.item as { title?: string; name?: string; value?: number | null; occurred_at?: string; recorded_at?: string })} className="ml-auto">edit</Button>
                        <Button variant="danger" onClick={() => removeMetric(entry.item.id)}>delete</Button>
                      </li>
                    );
                  })}
                  {metricEntries.length === 0 && <li className="text-gray-500 text-sm">No metrics.</li>}
                </ul>
              </div>
            )}
          </aside>
        </div>
      )}

      {view === 'feed' && (
        <p className="text-xs text-gray-500">
          External calendars (import/subscribe), the subscribe link and schedule export moved to{' '}
          <Link href="/calendar/share#external" className="underline">Calendar</Link>.
        </p>
      )}
    </div>
  );
}