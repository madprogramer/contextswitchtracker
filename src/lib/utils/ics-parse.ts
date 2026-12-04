export type ParsedICSEvent = {
  uid: string;
  title: string;
  description?: string;
  start: string; // ISO
  end?: string;   // ISO
  allDay: boolean;
  sourceName?: string;
};

function unfold(lines: string[]) {
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

function unescapeICS(text: string) {
  return text
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseDate(value: string, params: string): { iso: string; allDay: boolean } | null {
  const v = value.trim();
  // YYYYMMDD
  if (/^\d{8}$/.test(v) || params.includes('VALUE=DATE')) {
    const y = Number(v.slice(0, 4));
    const m = Number(v.slice(4, 6)) - 1;
    const d = Number(v.slice(6, 8));
    const dt = new Date(y, m, d, 0, 0, 0);
    return { iso: dt.toISOString(), allDay: true };
  }
  // YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (m) {
    const [, ys, mos, ds, hs, mins, ss, z] = m;
    if (z === 'Z') {
      return { iso: new Date(Date.UTC(+ys, +mos - 1, +ds, +hs, +mins, +ss)).toISOString(), allDay: false };
    }
    // Floating/local time - interpret as local
    const dt = new Date(+ys, +mos - 1, +ds, +hs, +mins, +ss);
    return { iso: dt.toISOString(), allDay: false };
  }
  // YYYYMMDDTHHMM
  const m2 = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(Z?)$/);
  if (m2) {
    const [, ys, mos, ds, hs, mins, z] = m2;
    if (z === 'Z') return { iso: new Date(Date.UTC(+ys, +mos - 1, +ds, +hs, +mins, 0)).toISOString(), allDay: false };
    return { iso: new Date(+ys, +mos - 1, +ds, +hs, +mins, 0).toISOString(), allDay: false };
  }
  const d = new Date(v);
  if (!Number.isNaN(d.getTime())) return { iso: d.toISOString(), allDay: false };
  return null;
}

export function parseICS(text: string, sourceName?: string): ParsedICSEvent[] {
  const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const lines = unfold(rawLines);
  const events: ParsedICSEvent[] = [];
  let cur: Partial<ParsedICSEvent> | null = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = { allDay: false, sourceName };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur?.start && cur?.title) {
        events.push({
          uid: cur.uid || `no-uid-${cur.start}-${cur.title}`,
          title: cur.title,
          description: cur.description,
          start: cur.start,
          end: cur.end,
          allDay: !!cur.allDay,
          sourceName,
        });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const keyPart = line.slice(0, idx);
    const value = unescapeICS(line.slice(idx + 1));
    const [name, ...paramParts] = keyPart.split(';');
    const params = paramParts.join(';').toUpperCase();
    const upper = name.toUpperCase();

    if (upper === 'SUMMARY') cur.title = value;
    else if (upper === 'DESCRIPTION') cur.description = value;
    else if (upper === 'UID') cur.uid = value;
    else if (upper === 'DTSTART') {
      const p = parseDate(value, params);
      if (p) { cur.start = p.iso; cur.allDay = p.allDay; }
    } else if (upper === 'DTEND') {
      const p = parseDate(value, params);
      if (p) { cur.end = p.iso; if (p.allDay) cur.allDay = true; }
    }
  }

  return events.sort((a, b) => a.start.localeCompare(b.start));
}
