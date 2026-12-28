/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, toDateInputValue, formatDateTime } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';

export function useDashboard(range: DateRange = 'today') {
  const supabase = createClient();
  const bounds = getDateBounds(range);
  const [goals, setGoals] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [interruptions, setInterruptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    let gq = supabase.from('goals').select('*').order('position');
    if (bounds.from) gq = gq.gte('date', toDateInputValue(bounds.from));
    if (bounds.to) gq = gq.lte('date', toDateInputValue(bounds.to));

    let eq = supabase.from('events').select('*').eq('kind', 'log').order('occurred_at');
    if (bounds.from) eq = eq.gte('occurred_at', bounds.from.toISOString());
    if (bounds.to) eq = eq.lte('occurred_at', bounds.to.toISOString());

    let iq = supabase.from('interruptions').select('*').order('occurred_at');
    if (bounds.from) iq = iq.gte('occurred_at', bounds.from.toISOString());
    if (bounds.to) iq = iq.lte('occurred_at', bounds.to.toISOString());

    const [{ data: g }, { data: e }, { data: i }] = await Promise.all([gq, eq, iq]);
    setGoals((g ?? []) as any[]);
    setEvents((e ?? []) as any[]);
    setInterruptions((i ?? []) as any[]);
    setLoading(false);
  }, [supabase, bounds.from, bounds.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = goals.filter((g) => g.status === 'done').length;
  const total = goals.length;

  return { goals, events, interruptions, loading, done, total, formatDateTime };
}
