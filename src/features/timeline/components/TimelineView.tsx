'use client';

import { useMemo, useState, useEffect } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import { toLocalDateTimeInput, fromLocalDateTimeInput, formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Event } from '../types';
import { useTimeline } from '../hooks/useTimeline';
import { useTags } from '@/features/tags/hooks/useTags';
import type { Tag } from '@/features/tags/types';
import { HeatmapView } from './HeatmapView';
import { MetricsView } from './MetricsView';

export function TimelineView() {
  const [range, setRange] = useState<DateRange>('today');
  const [view, setView] = useState<'feed' | 'heatmap' | 'metrics'>('feed');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [metricName, setMetricName] = useState('');
  const [metricValue, setMetricValue] = useState('');
  const [metricUnit, setMetricUnit] = useState('');
  const formatTime = (v: string) => new Date(v).toLocaleTimeString();

  const { entries, loading, addEvent, addInterruption, addMetric, removeEvent, removeMetric, updateEvent, updateInterruption, updateMetric } = useTimeline(range);
  const { tags, createTag, updateTag, attachTag, detachTag, tagsForEvents } = useTags();

  const metricPresets = useMemo(() => {
    const seen = new Map<string, { name: string; unit: string }>();
    for (const m of entries) {
      if (m.kind !== 'metric') continue;
      const key = `${m.item.name}::${m.item.unit ?? ''}`;
      if (!seen.has(key)) seen.set(key, { name: m.item.name, unit: m.item.unit ?? '' });
    }
    return Array.from(seen.values()).slice(0, 12);
  }, [entries]);

  function applyPreset(p: { name: string; unit: string }) {
    setMetricName(p.name);
    setMetricUnit(p.unit);
  }

  const [eventTagMap, setEventTagMap] = useState<Record<string, Tag[]>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set());
  const [newTagName, setNewTagName] = useState('');
  const [newTagCategory, setNewTagCategory] = useState('');
  const [editingTagCats, setEditingTagCats] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOccurredAt, setEditOccurredAt] = useState('');
  const [editMetricName, setEditMetricName] = useState('');
  const [editMetricValue, setEditMetricValue] = useState('');
  const [editMetricUnit, setEditMetricUnit] = useState('');
  const [exportFormat, setExportFormat] = useState<'markdown' | 'text'>('markdown');
  const [exportedText, setExportedText] = useState('');
  const [showExport, setShowExport] = useState(false);

  // Load tags for current events
  useEffect(() => {
    const eventIds = entries.filter((e) => e.kind === 'event').map((e) => e.item.id);
    void tagsForEvents(eventIds).then(setEventTagMap);
  }, [entries, tagsForEvents]);

  function startEdit(key: string, item: { title?: string; name?: string; value?: number | null; unit?: string | null; occurred_at?: string; recorded_at?: string }) {
    setEditingKey(key);
    setEditTitle(item.title ?? '');
    setEditMetricName(item.name ?? '');
    setEditMetricValue(item.value != null ? String(item.value) : '');
    setEditMetricUnit(item.unit ?? '');
    const at = item.occurred_at ?? item.recorded_at ?? '';
    setEditOccurredAt(at ? toLocalDateTimeInput(at) : '');
  }

  async function saveEdit(kind: 'event' | 'interruption' | 'metric', id: string) {
    const iso = fromLocalDateTimeInput(editOccurredAt);
    if (kind === 'metric') {
      if (!editMetricName.trim() || editMetricValue.trim() === '') return;
      await updateMetric(id, editMetricName, parseFloat(editMetricValue), editMetricUnit || null, iso);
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

  async function handleMetric() {
    if (submitting || !metricName.trim() || !metricValue.trim()) return;
    setSubmitting(true);
    const name = metricName;
    const value = parseFloat(metricValue);
    const unit = metricUnit;
    setMetricName('');
    setMetricValue('');
    setMetricUnit('');
    await addMetric(name, value, unit);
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

  async function handleCreateTag() {
    if (!newTagName.trim()) return;
    await createTag(newTagName.trim(), undefined, newTagCategory.trim() || undefined);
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
          const notes = (e.item as Event).notes ? `\n  > ${(e.item as Event).notes}` : '';
          return `- **${formatTime(e.at)}** ${(e.item as Event).title}${tagStr}${notes}`;
        })
        .join('\n');
    } else {
      out = selected
        .map((e) => {
          const t = eventTagMap[e.item.id] ?? [];
          const tagStr = t.length ? ` [${t.map((x) => x.name).join(', ')}]` : '';
          return `${formatTime(e.at)} ${(e.item as Event).title}${tagStr}`;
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
            <button
              type="button"
              onClick={() => setView('metrics')}
              className={`px-3 py-1 ${view === 'metrics' ? 'bg-black text-white' : 'bg-white'}`}
            >
              Metrics
            </button>
          </div>
          <DateRangeButtons value={range} onChange={setRange} />
        </div>
      </div>

      {view === 'heatmap' && <HeatmapView />}
      {view === 'metrics' && <MetricsView />}
      {view === 'feed' && (
        <div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Filter tags:</span>
          <Button type="button" variant="ghost" onClick={() => setEditingTagCats((v) => !v)}>{editingTagCats ? 'Done' : 'Edit categories'}</Button>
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
                  <label key={t.id} className="flex items-center gap-1 text-xs border rounded px-2 py-1 bg-white">
                    <span>{t.name}</span>
                    <input
                      className="w-24 rounded border px-1 py-0.5 text-xs"
                      placeholder="category"
                      defaultValue={t.category ?? ''}
                      onBlur={(e) => {
                        const cat = e.target.value.trim() || null;
                        if (cat !== (t.category ?? null)) void updateTag(t.id, { category: cat });
                      }}
                    />
                  </label>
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
          <input
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="New tag"
            className="rounded border px-2 py-1 text-sm"
          />
          <input
            value={newTagCategory}
            onChange={(e) => setNewTagCategory(e.target.value)}
            placeholder="Category (optional)"
            className="rounded border px-2 py-1 text-sm"
            list="tag-categories"
          />
          <datalist id="tag-categories">
            {Array.from(new Set(tags.map((t) => t.category).filter(Boolean) as string[])).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Button type="button" onClick={handleCreateTag}>+ tag</Button>
        </div>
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
        <p className="text-xs text-gray-500">
          Shortcuts: Enter = event · Ctrl/Cmd+Enter = interruption · Ctrl/Cmd+Shift+Enter = metric · Shift+Enter = new line
        </p>
      </div>

      <div className="flex flex-col gap-2">
        {metricPresets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-gray-500">Quick log:</span>
            {metricPresets.map((p) => (
              <button
                key={`${p.name}::${p.unit}`}
                type="button"
                onClick={() => applyPreset(p)}
                className="rounded border px-2 py-0.5 text-xs bg-white hover:bg-gray-100"
              >
                {p.name}{p.unit ? ` (${p.unit})` : ''}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2 flex-wrap">
          <input
            value={metricName}
            onChange={(e) => setMetricName(e.target.value)}
            placeholder="Metric name (e.g. mood)"
            className="flex-1 min-w-[140px] rounded border px-3 py-2 text-sm"
            disabled={submitting}
          />
          <input
            type="number"
            value={metricValue}
            onChange={(e) => setMetricValue(e.target.value)}
            placeholder="Value"
            className="w-24 rounded border px-3 py-2 text-sm"
            disabled={submitting}
          />
          <input
            value={metricUnit}
            onChange={(e) => setMetricUnit(e.target.value)}
            placeholder="Unit"
            className="w-20 rounded border px-3 py-2 text-sm"
            disabled={submitting}
          />
          <Button type="button" onClick={handleMetric} disabled={submitting || !metricName.trim() || !metricValue.trim()}>Log metric (Ctrl/Cmd+Shift+Enter)</Button>
        </div>
      </div>

      <ul className="space-y-2">
        {filteredEntries.map((entry) => {
          const key = `${entry.kind}-${entry.item.id}`;
          const isEditing = editingKey === key;
          if (isEditing) {
            return (
              <li key={key} className="border rounded p-2 space-y-2">
                {entry.kind === 'metric' ? (
                  <div className="flex gap-2 flex-wrap">
                    <input value={editMetricName} onChange={(e) => setEditMetricName(e.target.value)} placeholder="Metric name" className="flex-1 rounded border px-3 py-2 text-sm" />
                    <input type="number" value={editMetricValue} onChange={(e) => setEditMetricValue(e.target.value)} placeholder="Value" className="w-24 rounded border px-3 py-2 text-sm" />
                    <input value={editMetricUnit} onChange={(e) => setEditMetricUnit(e.target.value)} placeholder="Unit" className="w-20 rounded border px-3 py-2 text-sm" />
                  </div>
                ) : (
                  <Textarea value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                )}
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
                entry.kind === 'event' ? 'border-black' : entry.kind === 'metric' ? 'border-blue-500' : 'border-orange-500'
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
              <span>{entry.kind === 'metric' ? `${entry.item.name}: ${entry.item.value} ${entry.item.unit ?? ''}`.trim() : entry.item.title}</span>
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
              )}
              <Button
                variant="ghost"
                onClick={() => startEdit(key, entry.item as { title?: string; name?: string; value?: number | null; unit?: string | null; occurred_at?: string; recorded_at?: string })}
                className="ml-auto"
              >
                edit
              </Button>
              {entry.kind === 'event' ? (
                <Button variant="danger" onClick={() => removeEvent(entry.item.id)}>delete</Button>
              ) : entry.kind === 'metric' ? (
                <Button variant="danger" onClick={() => removeMetric(entry.item.id)}>delete</Button>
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
        </div>
      )}
    </div>
  );
}
