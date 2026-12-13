import { buildCalendar, buildVEvent, type VEventInput } from './ical';

export type ICSEventInput = VEventInput;

/** Single-event .ics file (times in UTC). */
export function buildICS(event: ICSEventInput): string {
  return buildCalendar([buildVEvent(event)]);
}

export function downloadICS(filename: string, ics: string) {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
