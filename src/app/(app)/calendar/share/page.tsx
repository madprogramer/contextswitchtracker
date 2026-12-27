import { CalendarHubView } from '@/features/calendar/components/CalendarHubView';
import type { SchedulePreset } from '@/features/calendar/rangePresets';
import { exportDaySourcesFromQuery } from '@/features/calendar/todayExport';

export default async function CalendarSharePage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string | string[]; sources?: string | string[] }>;
}) {
  const { preset, sources } = await searchParams;
  const initialExportPreset: SchedulePreset | undefined =
    preset === 'today' || preset === 'tomorrow' ? preset : undefined;
  const initialExportSources = exportDaySourcesFromQuery(sources);
  return <CalendarHubView initialExportPreset={initialExportPreset} initialExportSources={initialExportSources} />;
}
