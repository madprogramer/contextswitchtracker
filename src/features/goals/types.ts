import type { Database } from '@/lib/supabase/database.types';

export type GoalStatus = 'pending' | 'done' | 'failed' | 'carried';
export type Goal = Database['public']['Tables']['goals']['Row'];
export type GoalInsert = Database['public']['Tables']['goals']['Insert'];
export type GoalUpdate = Database['public']['Tables']['goals']['Update'];
export type Metric = Database['public']['Tables']['metrics']['Row'];
export type GoalTaskLink = Database['public']['Tables']['goal_tasks']['Row'];
