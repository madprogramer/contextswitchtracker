'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { useTags } from '@/features/tags/hooks/useTags';
import { useMetricDefinitions } from '@/features/metrics/hooks/useMetricDefinitions';
import { today } from '@/lib/utils/date';
import { useCommitments } from '../hooks/useCommitments';
import { CommitmentHistoryPanel } from './CommitmentHistoryPanel';
import { usePageView } from '@/features/telemetry/usePageView';
import type { Commitment, CommitmentPeriod, CommitmentStatus, CommitmentType, CommitmentUpdate, ObjectiveDirection } from '../types';

function nextWeek() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

export function CommitmentsView() {
  usePageView('page.commitments');
  const { tags } = useTags();
  const { definitions: metricDefs } = useMetricDefinitions();
  const { commitments, metricLatest, loading, addCommitment, updateCommitment, removeCommitment, hoursForPeriod, objectiveStatus, needsReview, historyByCommitment, revisionsByCommitment } = useCommitments();
  const [tab, setTab] = useState<CommitmentType>('time_allocation');

  // form
  const [title, setTitle] = useState('');
  const [mission, setMission] = useState('');
  const [tagId, setTagId] = useState('');
  const [period, setPeriod] = useState<CommitmentPeriod>('week');
  const [targetHours, setTargetHours] = useState('1');
  const [metricName, setMetricName] = useState('');
  const [direction, setDirection] = useState<ObjectiveDirection>('above');
  const [targetValue, setTargetValue] = useState('');
  const [rangeMin, setRangeMin] = useState('');
  const [rangeMax, setRangeMax] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [reviewOn, setReviewOn] = useState(nextWeek());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState<CommitmentStatus>('active');
  const [editTargetHours, setEditTargetHours] = useState('');
  const [editTargetValue, setEditTargetValue] = useState('');
  const [editRangeMin, setEditRangeMin] = useState('');
  const [editRangeMax, setEditRangeMax] = useState('');
  const [editReviewOn, setEditReviewOn] = useState('');
  const [editEndsOn, setEditEndsOn] = useState('');
  const [editNotes, setEditNotes] = useState('');


  const filtered = useMemo(() => commitments.filter((c) => c.type === tab), [commitments, tab]);

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const base = {
      type: tab,
      title: title.trim(),
      mission: mission.trim() || null,
      notes: notes.trim() || null,
      review_on: reviewOn || null,
      ends_on: endsOn || null,
      starts_on: today(),
      status: 'active' as const,
    };
    if (tab === 'time_allocation') {
      await addCommitment({
        ...base,
        tag_id: tagId || null,
        period,
        target_minutes: targetHours ? Math.round(parseFloat(targetHours) * 60) : null,
        metric_name: null, direction: null, target_value: null, range_min: null, range_max: null,
      });
    } else {
      await addCommitment({
        ...base,
        tag_id: null, period: null, target_minutes: null,
        metric_name: metricName.trim() || null,
        direction,
        target_value: direction !== 'between' && targetValue ? parseFloat(targetValue) : null,
        range_min: direction === 'between' && rangeMin ? parseFloat(rangeMin) : null,
        range_max: direction === 'between' && rangeMax ? parseFloat(rangeMax) : null,
      });
    }
    setTitle(''); setMission(''); setNotes(''); setMetricName(''); setTargetValue(''); setRangeMin(''); setRangeMax('');
    setSaving(false);
  }

  function startEdit(c: Commitment) {
    setEditingId(c.id);
    setEditTitle(c.title);
    setEditStatus(c.status);
    setEditTargetHours(c.target_minutes != null ? String(c.target_minutes / 60) : '');
    setEditTargetValue(c.target_value?.toString() ?? '');
    setEditRangeMin(c.range_min?.toString() ?? '');
    setEditRangeMax(c.range_max?.toString() ?? '');
    setEditReviewOn(c.review_on ?? '');
    setEditEndsOn(c.ends_on ?? '');
    setEditNotes(c.notes ?? '');
  }

  async function saveEdit(c: Commitment) {
    const patch: CommitmentUpdate = {
      title: editTitle.trim() || c.title,
      status: editStatus,
      review_on: editReviewOn || null,
      ends_on: editEndsOn || null,
      notes: editNotes.trim() || null,
    };
    if (c.type === 'time_allocation') {
      patch.target_minutes = editTargetHours ? Math.round(parseFloat(editTargetHours) * 60) : null;
    } else {
      if (c.direction !== 'between') patch.target_value = editTargetValue ? parseFloat(editTargetValue) : null;
      else { patch.range_min = editRangeMin ? parseFloat(editRangeMin) : null; patch.range_max = editRangeMax ? parseFloat(editRangeMax) : null; }
    }
    await updateCommitment(c.id, patch);
    setEditingId(null);
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Commitments</h1>
        <p className="text-sm text-gray-500">Long-term time allocations and objectives. Edit a commitment to change its target, status, or review date. Lives near tasks, but tracks accumulation (not one-off todos).</p>
      </div>

      {needsReview.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 space-y-2">
          <p className="text-sm font-medium text-amber-800">Needs review / ended ({needsReview.length})</p>
          {needsReview.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{c.title}</span>
              <span className="text-xs text-gray-500">{c.ends_on ? `ended ${c.ends_on}` : `review ${c.review_on}`}</span>
              <Button type="button" variant="ghost" onClick={() => startEdit(c)}>edit</Button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('time_allocation')} className={`rounded px-3 py-1 text-sm border ${tab === 'time_allocation' ? 'bg-black text-white' : 'bg-white'}`}>Time allocation</button>
        <button type="button" onClick={() => setTab('objective')} className={`rounded px-3 py-1 text-sm border ${tab === 'objective' ? 'bg-black text-white' : 'bg-white'}`}>Objectives</button>
      </div>

      <form onSubmit={onAdd} className="rounded border p-3 space-y-3">
        <p className="text-sm font-medium">New {tab === 'time_allocation' ? 'time allocation' : 'objective'}</p>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tab === 'time_allocation' ? 'e.g. Family time' : 'e.g. Data Horde advocacy reach'} />
        <Input value={mission} onChange={(e) => setMission(e.target.value)} placeholder="Mission (optional, e.g. Data Horde / data preservation)" />
        {tab === 'time_allocation' ? (
          <div className="flex flex-wrap gap-2">
            <select className="rounded border px-2 py-2 text-sm" value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">Link tag (required for tracking)</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select className="rounded border px-2 py-2 text-sm" value={period} onChange={(e) => setPeriod(e.target.value as CommitmentPeriod)}>
              <option value="day">Per day</option>
              <option value="week">Per week</option>
            </select>
            <input className="rounded border px-2 py-2 text-sm w-32" type="number" min={0.5} step={0.5} value={targetHours} onChange={(e) => setTargetHours(e.target.value)} placeholder="Hours" />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input className="rounded border px-2 py-2 text-sm" list="commitment-metric-names" value={metricName} onChange={(e) => setMetricName(e.target.value)} placeholder="Metric name (e.g. mood)" />
            <datalist id="commitment-metric-names">
              {metricDefs.map((d) => <option key={d.id} value={d.name} />)}
            </datalist>
            <select className="rounded border px-2 py-2 text-sm" value={direction} onChange={(e) => setDirection(e.target.value as ObjectiveDirection)}>
              <option value="above">Above</option>
              <option value="below">Below</option>
              <option value="between">Between</option>
            </select>
            {direction !== 'between' ? (
              <input className="rounded border px-2 py-2 text-sm w-28" type="number" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} placeholder="Target" />
            ) : (
              <>
                <input className="rounded border px-2 py-2 text-sm w-24" type="number" value={rangeMin} onChange={(e) => setRangeMin(e.target.value)} placeholder="Min" />
                <input className="rounded border px-2 py-2 text-sm w-24" type="number" value={rangeMax} onChange={(e) => setRangeMax(e.target.value)} placeholder="Max" />
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs text-gray-500">Review on <input type="date" className="rounded border px-2 py-1 text-sm ml-1" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} /></label>
          <label className="text-xs text-gray-500">Ends on <input type="date" className="rounded border px-2 py-1 text-sm ml-1" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></label>
        </div>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" rows={2} />
        <Button type="submit" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Add commitment'}</Button>
      </form>

      <ul className="space-y-3">
        {filtered.map((c) => {
          const isEditing = editingId === c.id;
          const hrs = c.type === 'time_allocation' ? hoursForPeriod(c) : 0;
          const targetHrs = (c.target_minutes ?? 0) / 60;
          const pct = targetHrs > 0 ? Math.min(100, Math.round((hrs / targetHrs) * 100)) : 0;
          const objStatus = c.type === 'objective' ? objectiveStatus(c) : null;
          const latest = c.metric_name ? metricLatest[c.metric_name] : null;
          const due = c.status === 'active' && ((c.review_on && c.review_on <= today()) || (c.ends_on && c.ends_on <= today()));
          return (
            <li key={c.id} className={`rounded border p-3 space-y-2 ${due ? 'border-amber-300 bg-amber-50' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{c.title}</span>
                <span className="text-xs rounded bg-gray-100 px-2 py-0.5">{c.status}</span>
                {c.mission && <span className="whitespace-pre-wrap break-words text-xs text-gray-500">mission: {c.mission}</span>}
                {due && <span className="text-xs text-amber-700">needs review</span>}
              </div>

              {c.type === 'time_allocation' ? (
                <div className="space-y-1">
                  <p className="text-sm text-gray-700">
                    {c.period === 'day' ? 'Daily' : 'Weekly'} target: {(c.target_minutes ?? 0) / 60} hr
                    {c.tag_id ? ` · tag: ${tags.find((t) => t.id === c.tag_id)?.name ?? 'linked'}` : ''}
                  </p>
                  <div className="h-2 bg-gray-200 rounded overflow-hidden">
                    <div className="h-2 bg-green-600" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-xs text-gray-500">{hrs} / {targetHrs} hr ({pct}%) this {c.period === 'day' ? 'day' : 'week'}</p>
                  <p className="text-xs text-gray-400">Calculated from tagged events: each event counts its hour bin (e.g. 10:44 → 10:00–11:00). Multiple events in same hour = 1 hour.</p>
                </div>
              ) : (
                <div className="space-y-1 text-sm">
                  <p>Metric: <span className="font-medium">{c.metric_name || '—'}</span> · {c.direction === 'between' ? `between ${c.range_min ?? '—'} and ${c.range_max ?? '—'}` : `${c.direction} ${c.target_value ?? '—'}`}</p>
                  <p>Latest: <span className="font-medium">{latest ?? 'no data'}</span> {objStatus && <span className={`ml-2 text-xs rounded px-2 py-0.5 ${objStatus === 'satisfied' ? 'bg-green-100 text-green-700' : objStatus === 'broken' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{objStatus.replace('_', ' ')}</span>}</p>
                </div>
              )}

              <CommitmentHistoryPanel
                commitment={c}
                history={historyByCommitment[c.id] ?? []}
                revisions={revisionsByCommitment[c.id] ?? []}
              />

              {isEditing ? (
                <div className="space-y-2 border-t pt-2">
                  <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
                  <div className="flex flex-wrap gap-2 items-center">
                    <select className="rounded border px-2 py-2 text-sm" value={editStatus} onChange={(e) => setEditStatus(e.target.value as CommitmentStatus)}>
                      <option value="active">active</option>
                      <option value="paused">paused</option>
                      <option value="done">done</option>
                    </select>
                    <span className="text-xs text-gray-500">Extend the review date to keep it active.</span>
                  </div>
                  {c.type === 'time_allocation' ? (
                    <input className="rounded border px-2 py-2 text-sm w-32" type="number" min={0.5} step={0.5} value={editTargetHours} onChange={(e) => setEditTargetHours(e.target.value)} placeholder="Target hours" />
                  ) : c.direction !== 'between' ? (
                    <input className="rounded border px-2 py-2 text-sm w-32" type="number" value={editTargetValue} onChange={(e) => setEditTargetValue(e.target.value)} placeholder="Target" />
                  ) : (
                    <div className="flex gap-2">
                      <input className="rounded border px-2 py-2 text-sm w-24" type="number" value={editRangeMin} onChange={(e) => setEditRangeMin(e.target.value)} placeholder="Min" />
                      <input className="rounded border px-2 py-2 text-sm w-24" type="number" value={editRangeMax} onChange={(e) => setEditRangeMax(e.target.value)} placeholder="Max" />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 items-center">
                    <label className="text-xs text-gray-500">Review on <input type="date" className="rounded border px-2 py-1 text-sm ml-1" value={editReviewOn} onChange={(e) => setEditReviewOn(e.target.value)} /></label>
                    <label className="text-xs text-gray-500">Ends on <input type="date" className="rounded border px-2 py-1 text-sm ml-1" value={editEndsOn} onChange={(e) => setEditEndsOn(e.target.value)} /></label>
                  </div>
                  <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Notes" rows={2} />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => void saveEdit(c)}>Save</Button>
                    <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                    <Button
                      type="button"
                      variant="danger"
                      className="ml-auto"
                      onClick={() => { void removeCommitment(c.id); setEditingId(null); }}
                    >
                      delete
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 items-center">
                  {c.review_on && <span className="text-xs text-gray-500">review {c.review_on}</span>}
                  {c.ends_on && <span className="text-xs text-gray-500">ends {c.ends_on}</span>}
                  {c.notes && <span className="whitespace-pre-wrap break-words text-xs text-gray-500">{c.notes}</span>}
                  <Button type="button" variant="ghost" onClick={() => startEdit(c)} className="ml-auto">edit</Button>
                </div>
              )}
            </li>
          );
        })}
        {filtered.length === 0 && <li className="text-gray-500 text-sm">No {tab === 'time_allocation' ? 'time allocations' : 'objectives'} yet.</li>}
      </ul>
    </div>
  );
}
