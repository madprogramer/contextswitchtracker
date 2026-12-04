/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { MetricDefinition } from '../types';

export function useMetricDefinitions() {
  const supabase = createClient();
  const [definitions, setDefinitions] = useState<MetricDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('metric_definitions')
      .select('*')
      .order('name', { ascending: true });
    setDefinitions((data ?? []) as MetricDefinition[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void load(); }, [load]);

  const byId = useMemo(() => {
    const m: Record<string, MetricDefinition> = {};
    for (const d of definitions) m[d.id] = d;
    return m;
  }, [definitions]);

  const byNameLower = useMemo(() => {
    const m: Record<string, MetricDefinition> = {};
    for (const d of definitions) m[d.name.trim().toLowerCase()] = d;
    return m;
  }, [definitions]);

  async function createDefinition(name: string, category?: string | null, color?: string | null) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const existing = byNameLower[trimmed.toLowerCase()];
    if (existing) return existing;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('metric_definitions')
      .insert({ user_id: userData.user.id, name: trimmed, category: category ?? null, color: color ?? null })
      .select()
      .single();
    if (error) {
      // Unique conflict (case-insensitive) - fetch existing
      const { data: found } = await supabase
        .from('metric_definitions')
        .select('*')
        .ilike('name', trimmed)
        .limit(1)
        .maybeSingle();
      if (found) {
        const d = found as MetricDefinition;
        setDefinitions((prev) => prev.some((x) => x.id === d.id) ? prev : [...prev, d].sort((a,b)=>a.name.localeCompare(b.name)));
        return d;
      }
      console.error('createDefinition:', error.message);
      return null;
    }
    const d = data as MetricDefinition;
    setDefinitions((prev) => [...prev.filter((x) => x.id !== d.id), d].sort((a, b) => a.name.localeCompare(b.name)));
    return d;
  }

  async function updateDefinition(id: string, patch: { name?: string; category?: string | null; color?: string | null }) {
    const next: Record<string, unknown> = {};
    if (patch.name !== undefined) next.name = patch.name.trim();
    if (patch.category !== undefined) next.category = patch.category?.trim() || null;
    if (patch.color !== undefined) next.color = patch.color?.trim() || null;
    const { data, error } = await supabase
      .from('metric_definitions')
      .update(next)
      .eq('id', id)
      .select()
      .single();
    if (error) { console.error('updateDefinition:', error.message); return null; }
    const d = data as MetricDefinition;
    setDefinitions((prev) => prev.map((x) => (x.id === id ? d : x)).sort((a, b) => a.name.localeCompare(b.name)));
    return d;
  }

  async function removeDefinition(id: string) {
    await supabase.from('metric_definitions').delete().eq('id', id);
    setDefinitions((prev) => prev.filter((x) => x.id !== id));
  }

  async function resolveOrCreate(name: string) {
    return createDefinition(name);
  }

  const categories = useMemo(() => Array.from(new Set(definitions.map((d) => d.category).filter(Boolean) as string[])).sort(), [definitions]);

  return { definitions, loading, byId, byNameLower, categories, createDefinition, updateDefinition, removeDefinition, resolveOrCreate, reload: load };
}
