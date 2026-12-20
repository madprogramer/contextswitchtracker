/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDateBounds, toDateInputValue, today, toLocalDateString } from '@/lib/utils/date';
import type { DateRange } from '@/lib/utils/date';
import type { Goal, GoalStatus } from '../types';
import { track } from '@/lib/telemetry/client';

function isPastDate(dateStr: string): boolean {
  return dateStr < today();
}

export function derivedStatus(goal: Goal): GoalStatus {
  if (goal.status === 'pending' && isPastDate(goal.date)) return 'carried';
  return goal.status as GoalStatus;
}

export function useGoals(range: DateRange = 'today') {
  const supabase = createClient();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const submittingRef = useRef(false);
  const [title, setTitle] = useState('');
  const [criterion, setCriterion] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [yesterdayPending, setYesterdayPending] = useState<Goal[]>([]);
  const [selectedCarry, setSelectedCarry] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const bounds = getDateBounds(range);
    let query = supabase.from('goals').select('*').order('position');
    if (bounds.from) query = query.gte('date', toDateInputValue(bounds.from));
    if (bounds.to) query = query.lte('date', toDateInputValue(bounds.to));
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = toLocalDateString(yesterday);
    const [{ data }, { data: yData }] = await Promise.all([
      query,
      supabase.from('goals').select('*').eq('date', yStr).eq('status', 'pending'),
    ]);
    setGoals((data ?? []) as Goal[]);
    setYesterdayPending((yData ?? []) as Goal[]);
    setSelectedCarry(new Set());
    setError(null);
    setLoading(false);
  }, [supabase, range, setError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addGoal(e: React.FormEvent): Promise<Goal | null> {
    e.preventDefault();
    if (submittingRef.current || !title.trim()) return null;
    submittingRef.current = true;
    const savedTitle = title;
    const savedCriterion = criterion;
    const savedNotes = notes;
    setTitle('');
    setCriterion('');
    setNotes('');
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes); return null; }
      const { data, error } = await supabase
        .from('goals')
        .insert({
          user_id: userData.user.id,
          date: today(),
          title: savedTitle.trim(),
          criterion: savedCriterion.trim() || null,
          notes: savedNotes.trim() || null,
          status: 'pending',
          position: goals.length,
        })
        .select()
        .single();
      if (error) { setError(error.message); setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes); return null; }
      if (data) {
        setGoals((g) => [...g, data as Goal]);
        setError(null);
        track('goal.create');
        return data as Goal;
      }
      setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes);
      return null;
    } catch {
      setTitle(savedTitle); setCriterion(savedCriterion); setNotes(savedNotes);
      return null;
    } finally {
      submittingRef.current = false;
    }
  }

  async function setStatus(goal: Goal, status: GoalStatus) {
    const { data, error } = await supabase
      .from('goals')
      .update({ status })
      .eq('id', goal.id)
      .select()
      .single();
    if (error) {
      console.error('Failed to update goal status:', error.message);
      setError(error.message);
      return;
    }
    if (data) {
      setGoals((g) => g.map((x) => (x.id === goal.id ? (data as Goal) : x)));
      track('goal.status');
    }
  }

  async function updateGoal(id: string, patch: Partial<Goal>) {
    const { data, error } = await supabase.from('goals').update(patch).eq('id', id).select().single();
    if (error) {
      console.error('Failed to update goal:', error.message);
      setError(error.message);
      return;
    }
    if (data) setGoals((g) => g.map((x) => (x.id === id ? (data as Goal) : x)));
  }

  async function carryOver(goal: Goal) {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    // mark original as carried
    await supabase.from('goals').update({ status: 'carried' }).eq('id', goal.id);
    // create today's copy
    const { data } = await supabase
      .from('goals')
      .insert({
        user_id: userData.user.id,
        date: today(),
        title: goal.title,
        criterion: goal.criterion,
        notes: goal.notes,
        status: 'pending',
        carried_from: goal.id,
        position: goals.length,
      })
      .select()
      .single();
    if (data) {
      track('goal.carryover');
      setGoals((g) =>
        g.map((x) => (x.id === goal.id ? { ...x, status: 'carried' } : x)).concat(data as Goal),
      );
      setYesterdayPending((prev) => prev.filter((g) => g.id !== goal.id));
      setSelectedCarry((prev) => {
        const next = new Set(prev);
        next.delete(goal.id);
        return next;
      });
    }
  }

  async function carryOverYesterday() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yStr = toLocalDateString(yesterday);
    const { data } = await supabase
      .from('goals')
      .select('*')
      .eq('date', yStr)
      .eq('status', 'pending');
    for (const g of (data ?? []) as Goal[]) {
      await carryOver(g);
    }
  }

  async function carryOverSelected(selected: Goal[]) {
    for (const g of selected) {
      await carryOver(g);
    }
  }

  async function discardGoal(goal: Goal) {
    const { data, error } = await supabase
      .from('goals')
      .update({ status: 'carried' })
      .eq('id', goal.id)
      .select()
      .single();
    if (error) {
      setError(error.message);
      return;
    }
    if (data) {
      setYesterdayPending((prev) => prev.filter((g) => g.id !== goal.id));
      setSelectedCarry((prev) => {
        const next = new Set(prev);
        next.delete(goal.id);
        return next;
      });
    }
  }

  async function remove(id: string) {
    await supabase.from('goals').delete().eq('id', id);
    setGoals((g) => g.filter((x) => x.id !== id));
  }

  const pendingYesterday = goals.filter((g) => g.date < today() && g.status === 'pending').length;

  return {
    goals,
    loading,
    error,
    title,
    setTitle,
    criterion,
    setCriterion,
    notes,
    setNotes,
    addGoal,
    setStatus,
    updateGoal,
    carryOver,
    discardGoal,
    carryOverSelected,
    carryOverYesterday,
    yesterdayPending,
    selectedCarry,
    setSelectedCarry,
    remove,
    derivedStatus,
    pendingYesterday,
  };
}
