/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Tag } from '../types';

export function useTags() {
  const supabase = createClient();
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase.from('tags').select('*').order('category').order('name');
    setTags((data ?? []) as Tag[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createTag(name: string, color?: string, category?: string): Promise<Tag | null> {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;
    const { data, error } = await supabase
      .from('tags')
      .insert({ user_id: userData.user.id, name: name.trim(), color: color ?? null, category: category?.trim() || null })
      .select()
      .single();
    if (error) {
      console.error('createTag:', error.message);
      return null;
    }
    if (data) {
      setTags((prev) => [...prev, data as Tag].sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name)));
      return data as Tag;
    }
    return null;
  }

  async function deleteTag(id: string) {
    await supabase.from('tags').delete().eq('id', id);
    setTags((prev) => prev.filter((t) => t.id !== id));
  }

  async function updateTag(id: string, patch: { name?: string; color?: string | null; category?: string | null }) {
    const { data, error } = await supabase.from('tags').update(patch).eq('id', id).select().single();
    if (error) { console.error('updateTag:', error.message); return; }
    if (data) setTags((prev) => prev.map((t) => (t.id === id ? (data as Tag) : t)).sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name)));
  }

  async function attachTag(eventId: string, tagId: string) {
    const { error } = await supabase.from('event_tags').insert({ event_id: eventId, tag_id: tagId });
    if (error) console.error('attachTag:', error.message);
  }

  async function detachTag(eventId: string, tagId: string) {
    await supabase.from('event_tags').delete().eq('event_id', eventId).eq('tag_id', tagId);
  }

  const tagsForEvents = useCallback(async (eventIds: string[]): Promise<Record<string, Tag[]>> => {
    if (eventIds.length === 0) return {};
    const { data: links } = await supabase
      .from('event_tags')
      .select('event_id, tag_id')
      .in('event_id', eventIds);
    const map: Record<string, string[]> = {};
    for (const l of links ?? []) {
      (map[l.event_id] ??= []).push(l.tag_id);
    }
    const result: Record<string, Tag[]> = {};
    for (const id of eventIds) {
      const ids = map[id] ?? [];
      result[id] = tags.filter((t) => ids.includes(t.id));
    }
    return result;
  }, [supabase, tags]);

  return { tags, loading, createTag, deleteTag, updateTag, attachTag, detachTag, tagsForEvents, reload: load };
}
