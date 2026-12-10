import type { Database } from '@/lib/supabase/database.types';

export type Commitment = Database['public']['Tables']['commitments']['Row'];
export type CommitmentInsert = Database['public']['Tables']['commitments']['Insert'];
export type CommitmentUpdate = Database['public']['Tables']['commitments']['Update'];
export type CommitmentTimeLog = Database['public']['Tables']['commitment_time_logs']['Row'];
export type CommitmentHistory = Database['public']['Tables']['commitment_history']['Row'];
export type CommitmentRevision = Database['public']['Tables']['commitment_revisions']['Row'];

export type CommitmentType = 'time_allocation' | 'objective';
export type CommitmentStatus = 'active' | 'paused' | 'done';
export type CommitmentPeriod = 'day' | 'week';
export type ObjectiveDirection = 'above' | 'below' | 'between';
export type CommitmentOutcome = 'satisfied' | 'broken' | 'no_data';

export const REVISION_FIELDS = [
  'title',
  'status',
  'tag_id',
  'period',
  'target_minutes',
  'metric_name',
  'direction',
  'target_value',
  'range_min',
  'range_max',
  'mission',
  'starts_on',
  'ends_on',
  'review_on',
  'notes',
] as const;
