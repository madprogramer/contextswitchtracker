'use client';

import { Button, Input } from '@/components/ui';
import { useInterruptions } from '../hooks/useInterruptions';

export function InterruptionsView() {
  const { items, title, setTitle, loading, add, toggleResolved, remove, formatDateTime } = useInterruptions();

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Interruptions</h1>
      <form onSubmit={add} className="flex gap-2">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New interruption"
        />
        <Button type="submit">Add now</Button>
      </form>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2">
            <span className="text-xs text-gray-500">{formatDateTime(i.occurred_at)}</span>
            <span>{i.title}</span>
            <Button variant="ghost" onClick={() => toggleResolved(i)}>
              {i.resolved_at ? 'reopen' : 'resolve'}
            </Button>
            <Button variant="danger" onClick={() => remove(i.id)}>
              delete
            </Button>
          </li>
        ))}
        {items.length === 0 && <li className="text-gray-500">No interruptions.</li>}
      </ul>
    </div>
  );
}
