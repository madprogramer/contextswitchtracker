import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Metric } from '../types';

export function useMetrics() {
  const supabase = createClient();
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('metrics').select('*').order('recorded_at', { ascending: false }).limit(500);
      setMetrics(((data ?? []) as Metric[]).reverse());
      setLoading(false);
    })();
  }, [supabase]);

  async function renameMetric(oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const { error } = await supabase.from('metrics').update({ name: trimmed }).eq('name', oldName);
    if (error) { console.error('renameMetric:', error.message); return; }
    setMetrics((prev) => prev.map((m) => (m.name === oldName ? { ...m, name: trimmed } : m)));
  }

  const names = Array.from(new Set(metrics.map((m) => m.name))).sort();

  return { metrics, names, loading, renameMetric };
}
