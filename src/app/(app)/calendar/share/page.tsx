import { CalendarHubView } from '@/features/calendar/components/CalendarHubView';
import type { SchedulePreset } from '@/features/calendar/rangePresets';

export default async function CalendarSharePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string | string[] }>;
}) {
  const { preset } = await searchParams;
  const initialExportPreset: SchedulePreset | undefined = preset === 'today' ? 'today' : undefined;
  return <CalendarHubView initialExportPreset={initialExportPreset} />;
}
