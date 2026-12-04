import { useEffect, useMemo, useState } from 'react';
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
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      const { data: def } = await supabase.from('metric_definitions').select('id').eq('user_id', userData.user.id).ilike('name', oldName).limit(1).maybeSingle();
      if (def?.id) {
        await supabase.from('metric_definitions').update({ name: trimmed }).eq('id', def.id);
      }
    }
    const { error } = await supabase.from('metrics').update({ name: trimmed }).eq('name', oldName);
    if (error) { console.error('renameMetric:', error.message); return; }
    setMetrics((prev) => prev.map((m) => (m.name === oldName ? { ...m, name: trimmed } : m)));
  }

  // Recent-first: metrics are stored chronologically, so scan from end.
  const names = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = metrics.length - 1; i >= 0; i--) {
      const n = metrics[i].name;
      if (!seen.has(n)) { seen.add(n); out.push(n); }
    }
    return out;
  }, [metrics]);

  const latestByName = useMemo(() => {
    const map: Record<string, Metric> = {};
    for (const m of metrics) map[m.name] = m; // chronological => last wins
    return map;
  }, [metrics]);

  return { metrics, names, loading, renameMetric, latestByName };
}
