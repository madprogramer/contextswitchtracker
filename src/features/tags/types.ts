import type { Database } from '@/lib/supabase/database.types';

export type Tag = Database['public']['Tables']['tags']['Row'];
export type TagInsert = Database['public']['Tables']['tags']['Insert'];
export type EventTag = Database['public']['Tables']['event_tags']['Row'];