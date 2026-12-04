import type { Database } from '@/lib/supabase/database.types';

export type MetricDefinition = Database['public']['Tables']['metric_definitions']['Row'];
export type MetricDefinitionInsert = Database['public']['Tables']['metric_definitions']['Insert'];
export type MetricDefinitionUpdate = Database['public']['Tables']['metric_definitions']['Update'];
