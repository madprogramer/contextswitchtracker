export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  __InternalSupabase: {
    PostgrestVersion: '12';
  };
  public: {
    Tables: {
      automation_tokens: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          token_hash: string;
          enabled: boolean;
          created_at: string;
          rotated_at: string | null;
          last_used_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          label?: string;
          token_hash: string;
          enabled?: boolean;
          created_at?: string;
          rotated_at?: string | null;
          last_used_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          label?: string;
          token_hash?: string;
          enabled?: boolean;
          created_at?: string;
          rotated_at?: string | null;
          last_used_at?: string | null;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      attachments: {
        Row: {
          id: string;
          user_id: string;
          task_id: string | null;
          event_id: string | null;
          goal_id: string | null;
          storage_path: string;
          thumb_path: string | null;
          display_path: string | null;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          thumb_bytes: number | null;
          display_bytes: number | null;
          width: number | null;
          height: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id?: string | null;
          event_id?: string | null;
          goal_id?: string | null;
          storage_path: string;
          thumb_path?: string | null;
          display_path?: string | null;
          file_name: string;
          mime_type: string;
          size_bytes: number;
          thumb_bytes?: number | null;
          display_bytes?: number | null;
          width?: number | null;
          height?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string | null;
          event_id?: string | null;
          goal_id?: string | null;
          storage_path?: string;
          thumb_path?: string | null;
          display_path?: string | null;
          file_name?: string;
          mime_type?: string;
          size_bytes?: number;
          thumb_bytes?: number | null;
          display_bytes?: number | null;
          width?: number | null;
          height?: number | null;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      goals: {
        Row: {
          id: string;
          user_id: string;
          date: string;
          title: string;
          status: string;
          criterion: string | null;
          notes: string | null;
          carried_from: string | null;
          lineage_id: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          date?: string;
          title: string;
          status?: string;
          criterion?: string | null;
          notes?: string | null;
          carried_from?: string | null;
          lineage_id?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          date?: string;
          title?: string;
          status?: string;
          criterion?: string | null;
          notes?: string | null;
          carried_from?: string | null;
          lineage_id?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      goal_tasks: {
        Row: {
          user_id: string;
          goal_id: string;
          task_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          goal_id: string;
          task_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          goal_id?: string;
          task_id?: string;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      events: {
        Row: {
          id: string;
          user_id: string;
          occurred_at: string;
          title: string;
          notes: string | null;
          kind: 'log' | 'appointment' | 'key_date';
          ends_at: string | null;
          all_day: boolean;
          location: string | null;
          recurrence: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
          privacy: 'full' | 'partial' | 'busy';
          source_task_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          occurred_at?: string;
          title: string;
          notes?: string | null;
          kind?: 'log' | 'appointment' | 'key_date';
          ends_at?: string | null;
          all_day?: boolean;
          location?: string | null;
          recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
          privacy?: 'full' | 'partial' | 'busy';
          source_task_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          occurred_at?: string;
          title?: string;
          notes?: string | null;
          kind?: 'log' | 'appointment' | 'key_date';
          ends_at?: string | null;
          all_day?: boolean;
          location?: string | null;
          recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
          privacy?: 'full' | 'partial' | 'busy';
          source_task_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      interruptions: {
        Row: {
          id: string;
          user_id: string;
          occurred_at: string;
          title: string;
          resolved_at: string | null;
          event_id: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          occurred_at?: string;
          title: string;
          resolved_at?: string | null;
          event_id?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          occurred_at?: string;
          title?: string;
          resolved_at?: string | null;
          event_id?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      metrics: {
        Row: {
          id: string;
          user_id: string;
          metric_definition_id: string | null;
          name: string;
          value: number | null;
          unit: string | null;
          goal_id: string | null;
          goal_completed_at: string | null;
          recorded_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          metric_definition_id?: string | null;
          name: string;
          value?: number | null;
          unit?: string | null;
          goal_id?: string | null;
          goal_completed_at?: string | null;
          recorded_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          metric_definition_id?: string | null;
          name?: string;
          value?: number | null;
          unit?: string | null;
          goal_id?: string | null;
          goal_completed_at?: string | null;
          recorded_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      metric_definitions: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          category: string | null;
          color: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          category?: string | null;
          color?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          category?: string | null;
          color?: string | null;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };

      calendar_feeds: {
        Row: {
          id: string;
          user_id: string;
          token: string;
          enabled: boolean;
          include_events: boolean;
          include_tasks: boolean;
          include_interruptions: boolean;
          time_zone: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          token?: string;
          enabled?: boolean;
          include_events?: boolean;
          include_tasks?: boolean;
          include_interruptions?: boolean;
          time_zone?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          token?: string;
          enabled?: boolean;
          include_events?: boolean;
          include_tasks?: boolean;
          include_interruptions?: boolean;
          time_zone?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };

      calendar_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          url: string;
          color: string | null;
          enabled: boolean;
          last_fetched_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          url: string;
          color?: string | null;
          enabled?: boolean;
          last_fetched_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          url?: string;
          color?: string | null;
          enabled?: boolean;
          last_fetched_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      tags: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          color: string | null;
          category: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          color?: string | null;
          category?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          color?: string | null;
          category?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      event_tags: {
        Row: {
          event_id: string;
          tag_id: string;
          created_at: string;
        };
        Insert: {
          event_id: string;
          tag_id: string;
          created_at?: string;
        };
        Update: {
          event_id?: string;
          tag_id?: string;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          done: boolean;
          uid: string;
          notes: string | null;
          due_at: string | null;
          dtstart_at: string | null;
          priority: number;
          status: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';
          percent_complete: number;
          completed_at: string | null;
          list_id: string | null;
          parent_id: string | null;
          sequence: number;
          source_event_id: string | null;
          privacy: 'full' | 'partial' | 'busy';
          due_all_day: boolean;
          dtstart_all_day: boolean;
          closed_at: string | null;
          outcome_note: string | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          done?: boolean;
          uid: string;
          notes?: string | null;
          due_at?: string | null;
          dtstart_at?: string | null;
          priority?: number;
          status?: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';
          percent_complete?: number;
          completed_at?: string | null;
          list_id?: string | null;
          parent_id?: string | null;
          sequence?: number;
          source_event_id?: string | null;
          privacy?: 'full' | 'partial' | 'busy';
          due_all_day?: boolean;
          dtstart_all_day?: boolean;
          closed_at?: string | null;
          outcome_note?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          done?: boolean;
          uid?: string;
          notes?: string | null;
          due_at?: string | null;
          dtstart_at?: string | null;
          priority?: number;
          status?: 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';
          percent_complete?: number;
          completed_at?: string | null;
          list_id?: string | null;
          parent_id?: string | null;
          sequence?: number;
          source_event_id?: string | null;
          privacy?: 'full' | 'partial' | 'busy';
          due_all_day?: boolean;
          dtstart_all_day?: boolean;
          closed_at?: string | null;
          outcome_note?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      task_dependencies: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          depends_on_task_id: string;
          kind: 'hard' | 'soft';
          note: string | null;
          waived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          depends_on_task_id: string;
          kind?: 'hard' | 'soft';
          note?: string | null;
          waived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          depends_on_task_id?: string;
          kind?: 'hard' | 'soft';
          note?: string | null;
          waived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      task_outcomes: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          outcome: 'success' | 'failed';
          closed_at: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          outcome: 'success' | 'failed';
          closed_at?: string;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          outcome?: 'success' | 'failed';
          closed_at?: string;
          note?: string | null;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      task_executions: {
        Row: {
          id: string;
          user_id: string;
          task_id: string;
          parent_execution_id: string | null;
          origin: 'external_request' | 'internal' | 'delegation';
          actor_type: 'self' | 'machine' | 'person';
          actor_label: string | null;
          started_at: string;
          ended_at: string | null;
          status: 'running' | 'completed' | 'failed' | 'cancelled';
          source: 'manual' | 'api' | 'cli';
          external_id: string | null;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          task_id: string;
          parent_execution_id?: string | null;
          origin?: 'external_request' | 'internal' | 'delegation';
          actor_type?: 'self' | 'machine' | 'person';
          actor_label?: string | null;
          started_at?: string;
          ended_at?: string | null;
          status?: 'running' | 'completed' | 'failed' | 'cancelled';
          source?: 'manual' | 'api' | 'cli';
          external_id?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          task_id?: string;
          parent_execution_id?: string | null;
          origin?: 'external_request' | 'internal' | 'delegation';
          actor_type?: 'self' | 'machine' | 'person';
          actor_label?: string | null;
          started_at?: string;
          ended_at?: string | null;
          status?: 'running' | 'completed' | 'failed' | 'cancelled';
          source?: 'manual' | 'api' | 'cli';
          external_id?: string | null;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      task_lists: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          uid: string;
          color: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          uid: string;
          color?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          uid?: string;
          color?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      commitments: {
        Row: {
          id: string;
          user_id: string;
          type: 'time_allocation' | 'objective';
          title: string;
          status: 'active' | 'paused' | 'done';
          tag_id: string | null;
          period: 'day' | 'week' | null;
          target_minutes: number | null;
          metric_name: string | null;
          direction: 'above' | 'below' | 'between' | null;
          target_value: number | null;
          range_min: number | null;
          range_max: number | null;
          mission: string | null;
          starts_on: string;
          ends_on: string | null;
          review_on: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          type: 'time_allocation' | 'objective';
          title: string;
          status?: 'active' | 'paused' | 'done';
          tag_id?: string | null;
          period?: 'day' | 'week' | null;
          target_minutes?: number | null;
          metric_name?: string | null;
          direction?: 'above' | 'below' | 'between' | null;
          target_value?: number | null;
          range_min?: number | null;
          range_max?: number | null;
          mission?: string | null;
          starts_on?: string;
          ends_on?: string | null;
          review_on?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          type?: 'time_allocation' | 'objective';
          title?: string;
          status?: 'active' | 'paused' | 'done';
          tag_id?: string | null;
          period?: 'day' | 'week' | null;
          target_minutes?: number | null;
          metric_name?: string | null;
          direction?: 'above' | 'below' | 'between' | null;
          target_value?: number | null;
          range_min?: number | null;
          range_max?: number | null;
          mission?: string | null;
          starts_on?: string;
          ends_on?: string | null;
          review_on?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      commitment_time_logs: {
        Row: {
          id: string;
          user_id: string;
          commitment_id: string;
          minutes: number;
          logged_on: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          commitment_id: string;
          minutes: number;
          logged_on?: string;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          commitment_id?: string;
          minutes?: number;
          logged_on?: string;
          note?: string | null;
          created_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      commitment_history: {
        Row: {
          id: string;
          user_id: string;
          commitment_id: string;
          date: string;
          kind: 'time_allocation' | 'objective';
          outcome: 'satisfied' | 'broken' | 'no_data';
          metric_value: number | null;
          progress_minutes: number | null;
          target_minutes: number | null;
          target_value: number | null;
          range_min: number | null;
          range_max: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          commitment_id: string;
          date: string;
          kind: 'time_allocation' | 'objective';
          outcome: 'satisfied' | 'broken' | 'no_data';
          metric_value?: number | null;
          progress_minutes?: number | null;
          target_minutes?: number | null;
          target_value?: number | null;
          range_min?: number | null;
          range_max?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          commitment_id?: string;
          date?: string;
          kind?: 'time_allocation' | 'objective';
          outcome?: 'satisfied' | 'broken' | 'no_data';
          metric_value?: number | null;
          progress_minutes?: number | null;
          target_minutes?: number | null;
          target_value?: number | null;
          range_min?: number | null;
          range_max?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      commitment_revisions: {
        Row: {
          id: string;
          user_id: string;
          commitment_id: string;
          changed_at: string;
          changes: Json;
        };
        Insert: {
          id?: string;
          user_id: string;
          commitment_id: string;
          changed_at?: string;
          changes: Json;
        };
        Update: {
          id?: string;
          user_id?: string;
          commitment_id?: string;
          changed_at?: string;
          changes?: Json;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      export_tokens: {
        Row: {
          id: string;
          user_id: string;
          token: string;
          enabled: boolean;
          created_at: string;
          rotated_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          token: string;
          enabled?: boolean;
          created_at?: string;
          rotated_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          token?: string;
          enabled?: boolean;
          created_at?: string;
          rotated_at?: string | null;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      calendar_shares: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          token: string;
          enabled: boolean;
          level: 'full' | 'partial' | 'busy';
          include_events: boolean;
          include_tasks: boolean;
          include_interruptions: boolean;
          include_exif: boolean;
          time_zone: string;
          last_accessed_at: string | null;
          rotated_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          token?: string;
          enabled?: boolean;
          level?: 'full' | 'partial' | 'busy';
          include_events?: boolean;
          include_tasks?: boolean;
          include_interruptions?: boolean;
          include_exif?: boolean;
          time_zone?: string;
          last_accessed_at?: string | null;
          rotated_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          token?: string;
          enabled?: boolean;
          level?: 'full' | 'partial' | 'busy';
          include_events?: boolean;
          include_tasks?: boolean;
          include_interruptions?: boolean;
          include_exif?: boolean;
          time_zone?: string;
          last_accessed_at?: string | null;
          rotated_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      day_privacy: {
        Row: {
          user_id: string;
          date: string;
          level: 'full' | 'partial' | 'busy';
          updated_at: string;
        };
        Insert: {
          user_id: string;
          date: string;
          level: 'full' | 'partial' | 'busy';
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          date?: string;
          level?: 'full' | 'partial' | 'busy';
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      user_settings: {
        Row: {
          user_id: string;
          telemetry_enabled: boolean;
          display_name: string;
          merge_window_minutes: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          telemetry_enabled?: boolean;
          display_name?: string;
          merge_window_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          telemetry_enabled?: boolean;
          display_name?: string;
          merge_window_minutes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
      telemetry_events: {
        Row: {
          user_id: string;
          feature: string;
          day: string;
          count: number;
          first_used_at: string;
          last_used_at: string;
        };
        Insert: {
          user_id: string;
          feature: string;
          day: string;
          count?: number;
          first_used_at?: string;
          last_used_at?: string;
        };
        Update: {
          user_id?: string;
          feature?: string;
          day?: string;
          count?: number;
          first_used_at?: string;
          last_used_at?: string;
        };
        Relationships: {
          foreignKeyName: string;
          columns: string[];
          isOneToOne?: boolean;
          referencedRelation: string;
          referencedColumns: string[];
        }[];
      };
    };
    Views: Record<string, never>,
    Functions: {
      increment_telemetry_event: {
        Args: { p_feature: string; p_day: string; p_count?: number };
        Returns: undefined;
      };
      reorder_goals: {
        Args: { p_date: string; p_ids: string[] };
        Returns: undefined;
      };
    },
    Enums: Record<string, never>,
    CompositeTypes: Record<string, never>,
  };
}
