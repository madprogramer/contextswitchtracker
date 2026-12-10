import type { Database } from '@/lib/supabase/database.types';

export type Task = Database['public']['Tables']['tasks']['Row'];
export type TaskInsert = Database['public']['Tables']['tasks']['Insert'];
export type TaskUpdate = Database['public']['Tables']['tasks']['Update'];
export type TaskList = Database['public']['Tables']['task_lists']['Row'];

export type TaskStatus = Task['status'];

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: 'NEEDS-ACTION', label: 'Needs action' },
  { value: 'IN-PROCESS', label: 'In process' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

/** RFC 5545 PRIORITY: 0 = undefined, 1 = highest … 9 = lowest. */
export const TASK_PRIORITIES: { value: number; label: string }[] = [
  { value: 0, label: 'No priority' },
  { value: 1, label: '1 · highest' },
  { value: 3, label: '3 · high' },
  { value: 5, label: '5 · medium' },
  { value: 7, label: '7 · low' },
  { value: 9, label: '9 · lowest' },
];
