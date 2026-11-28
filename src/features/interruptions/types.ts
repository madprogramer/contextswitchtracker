import type { Database } from '@/lib/supabase/database.types';

export type Interruption = Database['public']['Tables']['interruptions']['Row'];
export type InterruptionInsert = Database['public']['Tables']['interruptions']['Insert'];
export type InterruptionUpdate = Database['public']['Tables']['interruptions']['Update'];
