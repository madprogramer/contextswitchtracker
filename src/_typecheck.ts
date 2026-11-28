import type { Database } from './lib/supabase/database.types';

type G = Database['public']['Tables']['goals'];
type Rel = G['Relationships'];
type Check = Rel extends { foreignKeyName: string; columns: string[]; isOneToOne?: boolean; referencedRelation: string; referencedColumns: string[] }[] ? 'YES' : 'NO';
const c: Check = 'YES';
export {};
void c;
