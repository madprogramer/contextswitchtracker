import type { Database } from '@/lib/supabase/database.types';

export type TaskExecution = Database['public']['Tables']['task_executions']['Row'];
export type TaskExecutionInsert = Database['public']['Tables']['task_executions']['Insert'];
export type TaskExecutionUpdate = Database['public']['Tables']['task_executions']['Update'];

export type AutomationTokenFull = Database['public']['Tables']['automation_tokens']['Row'];
/** Browser-safe columns: the stored hash is never fetched or displayed. */
export type AutomationToken = Pick<
  AutomationTokenFull,
  'id' | 'user_id' | 'label' | 'enabled' | 'created_at' | 'rotated_at' | 'last_used_at'
>;
export type AutomationTokenInsert = Pick<AutomationTokenFull, 'user_id' | 'label' | 'token_hash'>;

export const AUTOMATION_TOKEN_COLUMNS = 'id,user_id,label,enabled,created_at,rotated_at,last_used_at';

export type ExecutionActionResult<T> =
  | { ok: true; row: T }
  | { ok: false; error: string };

export type SimpleActionResult = { ok: true } | { ok: false; error: string };
