'use client';

import { Button, Input } from '@/components/ui';
import { useGoals } from '../hooks/useGoals';

export function GoalsView() {
  const { date, goals, loading, title, setTitle, addGoal, toggle, remove } = useGoals();

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Goals — {date}</h1>
      <form onSubmit={addGoal} className="flex gap-2">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New goal"
        />
        <Button type="submit">Add</Button>
      </form>
      <ul className="space-y-2">
        {goals.map((g) => (
          <li key={g.id} className="flex items-center gap-2">
            <input type="checkbox" checked={g.done} onChange={() => toggle(g)} />
            <span className={g.done ? 'line-through text-gray-400' : ''}>{g.title}</span>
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
