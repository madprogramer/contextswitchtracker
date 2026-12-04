function pad(n: number) {
  return String(n).padStart(2, '0');
}

function formatICSDateLocal(date: Date) {
  // Floating local time (no Z) for simplicity.
  return (
    date.getFullYear().toString() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}

function formatICSDateUTC(date: Date) {
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeICS(text: string) {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export type ICSEventInput = {
  uid: string;
  title: string;
  description?: string | null;
  start: string | Date;
  end?: string | Date | null;
  allDay?: boolean;
  url?: string;
};

export function buildICS(event: ICSEventInput): string {
  const start = new Date(event.start);
  const end = event.end ? new Date(event.end) : new Date(start.getTime() + 30 * 60 * 1000);
  const dtStamp = formatICSDateUTC(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Context Switch Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeICS(event.uid)}`,
    `DTSTAMP:${dtStamp}`,
  ];

  if (event.allDay) {
    const y = start.getFullYear();
    const m = pad(start.getMonth() + 1);
    const d = pad(start.getDate());
    const endDate = new Date(start);
    endDate.setDate(endDate.getDate() + 1);
    const y2 = endDate.getFullYear();
    const m2 = pad(endDate.getMonth() + 1);
    const d2 = pad(endDate.getDate());
    lines.push(`DTSTART;VALUE=DATE:${y}${m}${d}`);
    lines.push(`DTEND;VALUE=DATE:${y2}${m2}${d2}`);
  } else {
    lines.push(`DTSTART:${formatICSDateLocal(start)}`);
    lines.push(`DTEND:${formatICSDateLocal(end)}`);
  }

  lines.push(`SUMMARY:${escapeICS(event.title)}`);
  if (event.description) lines.push(`DESCRIPTION:${escapeICS(event.description)}`);
  if (event.url) lines.push(`URL:${escapeICS(event.url)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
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
