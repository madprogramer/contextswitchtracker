'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import { toLocalDateTimeInput, fromLocalDateTimeInput, formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Tag } from '@/features/tags/types';
import { useTimeline } from '../hooks/useTimeline';
import { useTags } from '@/features/tags/hooks/useTags';
import { HeatmapView } from './HeatmapView';

export function TimelineView() {
  const [range, setRange] = useState<DateRange>('today');
  const [view, setView] = useState<'feed' | 'heatmap'>('feed');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const formatTime = (v: string) => new Date(v).toLocaleTimeString();
  const { entries, loading, addEvent, addInterruption, removeEvent, updateEvent, updateInterruption } = useTimeline(range);
  const { tags, createTag, attachTag, detachTag, tagsForEvents } = useTags();

  const [eventTagMap, setEventTagMap] = useState<Record<string, Tag[]>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set());
  const [newTagName, setNewTagName] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOccurredAt, setEditOccurredAt] = useState('');
  const [exportFormat, setExportFormat] = useState<'markdown' | 'text'>('markdown');
  const [exportedText, setExportedText] = useState('');
  const [showExport, setShowExport] = useState(false);

  // Load tags for current events
  useEffect(() => {
    const eventIds = entries.filter((e) => e.kind === 'event').map((e) => e.item.id);
    if (eventIds.length === 0) { setEventTagMap({}); return; }
    void tagsForEvents(eventIds).then(setEventTagMap);
  }, [entries, tagsForEvents]);

  function startEdit(key: string, title: string, occurredAt: string) {
    setEditingKey(key);
    setEditTitle(title);
    setEditOccurredAt(toLocalDateTimeInput(occurredAt));
  }

  async function saveEdit(kind: 'event' | 'interruption', id: string) {
    const iso = fromLocalDateTimeInput(editOccurredAt);
    if (kind === 'event') await updateEvent(id, editTitle, iso);
    else await updateInterruption(id, editTitle, iso);
    setEditingKey(null);
  }

  async function handleEvent() {
    if (submitting || !text.trim()) return;
    setSubmitting(true);
    const saved = text;
    setText('');
    await addEvent(saved);
    setSubmitting(false);
  }

  async function handleInterruption() {
    if (submitting || !text.trim()) return;
    setSubmitting(true);
    const saved = text;
    setText('');
    await addInterruption(saved);
    setSubmitting(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (submitting) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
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

  async function handleCreateTag() {
    if (!newTagName.trim()) return;
    await createTag(newTagName.trim());
    setNewTagName('');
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
          const notes = e.item.notes ? `\n  > ${e.item.notes}` : '';
          return `- **${formatTime(e.at)}** ${e.item.title}${tagStr}${notes}`;
        })
        .join('\n');
    } else {
      out = selected
        .map((e) => {
          const t = eventTagMap[e.item.id] ?? [];
          const tagStr = t.length ? ` [${t.map((x) => x.name).join(', ')}]` : '';
          return `${formatTime(e.at)} ${e.item.title}${tagStr}`;
        })
        .join('\n');
    }
    setExportedText(out);
    setShowExport(true);
  }

  // Filtered entries
  const filteredEntries = entries.filter((e) => {
    if (e.kind !== 'event') return true;
    if (tagFilter.size === 0) return true;
    const t = eventTagMap[e.item.id] ?? [];
    return t.some((tag) => tagFilter.has(tag.id));
  });

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Timeline</h1>
        <div className="flex items-center gap-2">
          <div className="flex rounded border overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => setView('feed')}
              className={`px-3 py-1 ${view === 'feed' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Feed
            </button>
            <button
              type="button"
              onClick={() => setView('heatmap')}
              className={`px-3 py-1 ${view === 'heatmap' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Heatmap
            </button>
          </div>
          <DateRangeButtons value={range} onChange={setRange} />
        </div>
      </div>

      {view === 'heatmap' ? (
        <HeatmapView />
      ) : (<>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Filter tags:</span>
        {tags.map((t) => (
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
        ))}
        <input
          value={newTagName}
          onChange={(e) => setNewTagName(e.target.value)}
          placeholder="New tag"
          className="rounded border px-2 py-1 text-sm"
        />
        <Button type="button" onClick={handleCreateTag}>+ tag</Button>
        {tagFilter.size > 0 && (
          <Button type="button" variant="ghost" onClick={() => setTagFilter(new Set())}>Clear filter</Button>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={submitting}
          placeholder="Type here… Enter = event, Ctrl/Cmd+Enter = interruption, Shift+Enter = new line"
        />
        <div className="flex gap-2">
          <Button type="button" onClick={handleEvent} disabled={submitting || !text.trim()}>Add event (Enter)</Button>
          <Button type="button" variant="ghost" onClick={handleInterruption} disabled={submitting || !text.trim()}>Add interruption (Ctrl/Cmd+Enter)</Button>
        </div>
      </div>

      <ul className="space-y-2">
        {filteredEntries.map((entry) => {
          const key = `${entry.kind}-${entry.item.id}`;
          const isEditing = editingKey === key;
          if (isEditing) {
            return (
              <li key={key} className="border rounded p-2 space-y-2">
                <Textarea value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                <input
                  type="datetime-local"
                  value={editOccurredAt}
                  onChange={(e) => setEditOccurredAt(e.target.value)}
                  className="rounded border px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={() => saveEdit(entry.kind, entry.item.id)}>Save</Button>
                  <Button type="button" variant="ghost" onClick={() => setEditingKey(null)}>Cancel</Button>
                </div>
              </li>
            );
          }
          const tagsForEvent = entry.kind === 'event' ? (eventTagMap[entry.item.id] ?? []) : [];
          return (
            <li
              key={key}
              className={`flex flex-wrap items-center gap-2 border-l-2 pl-2 ${
                entry.kind === 'event' ? 'border-black' : 'border-orange-500'
              }`}
            >
              {entry.kind === 'event' && (
                <input
                  type="checkbox"
                  checked={selectedIds.has(entry.item.id)}
                  onChange={() => toggleSelect(entry.item.id)}
                />
              )}
              <span className="text-xs text-gray-500">{formatDateTime(entry.at)}</span>
              <span>{entry.item.title}</span>
              {entry.kind === 'interruption' && entry.item.resolved_at ? (
                <span className="text-xs text-orange-600">(resolved)</span>
              ) : null}
              {entry.kind === 'event' && (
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
                    onChange={(e) => {
                      if (e.target.value) handleAttachTag(entry.item.id, e.target.value);
                    }}
                  >
                    <option value="">+ tag</option>
                    {tags
                      .filter((t) => !tagsForEvent.some((x) => x.id === t.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                  </select>
                </div>
              )}
              <Button variant="ghost" onClick={() => startEdit(key, entry.item.title, entry.item.occurred_at)} className="ml-auto">
                edit
              </Button>
              {entry.kind === 'event' ? (
                <Button variant="danger" onClick={() => removeEvent(entry.item.id)}>
                  delete
                </Button>
              ) : null}
            </li>
          );
        })}
        {filteredEntries.length === 0 && <li className="text-gray-500">No entries.</li>}
      </ul>

      {/* Export panel */}
      <div className="rounded border p-3 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium">Export selected ({selectedIds.size})</span>
          <Button type="button" variant="ghost" onClick={() => {
            const ids = filteredEntries.filter((e) => e.kind === 'event').map((e) => e.item.id);
            setSelectedIds(new Set(ids));
          }}>Select all filtered</Button>
          <Button type="button" variant="ghost" onClick={() => setSelectedIds(new Set())}>Clear selection</Button>
          <select
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as 'markdown' | 'text')}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value="markdown">Markdown</option>
            <option value="text">Plain text</option>
          </select>
          <Button type="button" onClick={generateExport} disabled={selectedIds.size === 0}>Generate</Button>
          {showExport && (
            <Button type="button" variant="ghost" onClick={() => { navigator.clipboard.writeText(exportedText); }}>Copy</Button>
          )}
        </div>
        {showExport && (
          <Textarea value={exportedText} onChange={(e) => setExportedText(e.target.value)} rows={8} />
        )}
      </div>
      </>
      )}
    </div>
  );
}
