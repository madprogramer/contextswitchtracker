import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Metric } from '../types';

export function useMetrics() {
  const supabase = createClient();
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('metrics').select('*').order('recorded_at', { ascending: true }).limit(500);
      setMetrics((data ?? []) as Metric[]);
      setLoading(false);
    })();
  }, [supabase]);

  const names = Array.from(new Set(metrics.map((m) => m.name))).sort();

  return { metrics, names, loading };
}
