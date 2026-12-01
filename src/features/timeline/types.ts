import type { Database } from '@/lib/supabase/database.types';

export type Event = Database['public']['Tables']['events']['Row'];
export type Interruption = Database['public']['Tables']['interruptions']['Row'];
export type Metric = Database['public']['Tables']['metrics']['Row'];
export type EventInsert = Database['public']['Tables']['events']['Insert'];
export type InterruptionInsert = Database['public']['Tables']['interruptions']['Insert'];
export type MetricInsert = Database['public']['Tables']['metrics']['Insert'];
