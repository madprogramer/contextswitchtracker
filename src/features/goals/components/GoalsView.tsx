'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import { useGoals } from '../hooks/useGoals';

export function GoalsView() {
  const [range, setRange] = useState<DateRange>('today');
  const { goals, loading, title, setTitle, addGoal, toggle, remove } = useGoals(range);

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Goals</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>
      <form onSubmit={addGoal} className="flex flex-col gap-2">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New goal"
        />
        <Button type="submit" className="self-start">Add</Button>
      </form>
      <ul className="space-y-2">
        {goals.map((g) => (
          <li key={g.id} className="flex items-center gap-2">
            <input type="checkbox" checked={g.done} onChange={() => toggle(g)} />
            <span className={g.done ? 'line-through text-gray-400' : ''}>{g.title}</span>
            <span className="text-xs text-gray-400">{g.date}</span>
            <Button variant="danger" onClick={() => remove(g.id)} className="ml-auto">
              delete
            </Button>
          </li>
        ))}
        {goals.length === 0 && <li className="text-gray-500">No goals.</li>}
      </ul>
    </div>
  );
}
