/**
 * VTODO (CalDAV task) build/parse helpers — RFC 5545 / RFC 4791.
 * Kept dependency-free and separate from the VEVENT helpers so tasks can be
 * exported/imported without dragging event semantics along.
 */

export type VTodoStatus = 'NEEDS-ACTION' | 'IN-PROCESS' | 'COMPLETED' | 'CANCELLED';

export type VTodoInput = {
  uid: string;
  title: string;
  notes?: string | null;
  dtstart?: string | Date | null;
  due?: string | Date | null;
  priority?: number | null; // 0 = undefined, 1 = highest, 9 = lowest
  status?: VTodoStatus | null;
  percentComplete?: number | null;
  completedAt?: string | Date | null;
  categories?: string[];
  parentUid?: string | null;
  sequence?: number;
};

export type ParsedVTodo = {
  uid: string;
  title: string;
  notes?: string;
  dtstart?: string;
  due?: string;
  priority?: number;
  status?: VTodoStatus;
  percentComplete?: number;
  completedAt?: string;
  categories: string[];
  parentUid?: string;
  sequence?: number;
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function formatUTC(value: string | Date) {
  const d = typeof value === 'string' ? new Date(value) : value;
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

/** RFC 5545 TEXT escaping, plus line folding at 75 octets. */
function escapeText(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function foldLine(line: string): string[] {
  if (line.length <= 75) return [line];
  const out: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    out.push(` ${rest.slice(0, 74)}`);
    rest = rest.slice(74);
  }
  if (rest.length > 0) out.push(` ${rest}`);
  return out;
}

function toLines(...items: string[]) {
  return items.flatMap((line) => foldLine(line));
}

export function buildVTodo(todo: VTodoInput): string[] {
  const lines: string[] = ['BEGIN:VTODO'];
  lines.push(...toLines(`UID:${escapeText(todo.uid)}`));
  lines.push(...toLines(`DTSTAMP:${formatUTC(new Date())}`));
  lines.push(...toLines(`SEQUENCE:${Math.max(0, todo.sequence ?? 0)}`));
  lines.push(...toLines(`SUMMARY:${escapeText(todo.title)}`));
  if (todo.notes) lines.push(...toLines(`DESCRIPTION:${escapeText(todo.notes)}`));
  if (todo.dtstart) lines.push(...toLines(`DTSTART:${formatUTC(todo.dtstart)}`));
  if (todo.due) lines.push(...toLines(`DUE:${formatUTC(todo.due)}`));
  if (todo.completedAt) lines.push(...toLines(`COMPLETED:${formatUTC(todo.completedAt)}`));
  if (todo.priority != null && todo.priority > 0) lines.push(`PRIORITY:${todo.priority}`);
  if (todo.status) lines.push(`STATUS:${todo.status}`);
  if (todo.percentComplete != null) lines.push(`PERCENT-COMPLETE:${todo.percentComplete}`);
  if (todo.categories && todo.categories.length > 0) {
    lines.push(...toLines(`CATEGORIES:${todo.categories.map(escapeText).join(',')}`));
  }
  if (todo.parentUid) lines.push(...toLines(`RELATED-TO;RELTYPE=PARENT:${escapeText(todo.parentUid)}`));
  lines.push('END:VTODO');
  return lines;
}

export function buildVTodoCalendar(todos: VTodoInput[]): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Context Switch Tracker//Tasks//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const todo of todos) lines.push(...buildVTodo(todo));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

function unfoldLines(ics: string): string[] {
  const out: string[] = [];
  for (const line of ics.replace(/\r\n/g, '\n').split('\n')) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      out.push(line);
    }
  }
  return out;
}

/** Splits `NAME;PARAM=value:value` respecting quoted parameter values. */
function splitProperty(line: string): { name: string; params: string; value: string } | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon === -1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const semi = head.indexOf(';');
  const name = (semi === -1 ? head : head.slice(0, semi)).toUpperCase();
  const params = semi === -1 ? '' : head.slice(semi + 1);
  return { name, params, value };
}

function unescapeText(text: string) {
  return text
    .replace(/\\[nN]/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

/** Splits an RFC 5545 TEXT list on unescaped commas. */
function splitTextList(value: string): string[] {
  const out: string[] = [];
  let current = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '\\' && i + 1 < value.length) {
      current += ch + value[i + 1];
      i++;
      continue;
    }
    if (ch === ',') {
      out.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out.map((s) => unescapeText(s).trim()).filter((s) => s.length > 0);
}

function parseDate(value: string, params: string): string | null {
  const raw = value.trim();
  const isDate = /^\d{8}$/.test(raw) || /VALUE=DATE(?!-TIME)/i.test(params);
  if (isDate && /^\d{8}$/.test(raw)) {
    const y = Number(raw.slice(0, 4));
    const m = Number(raw.slice(4, 6)) - 1;
    const d = Number(raw.slice(6, 8));
    return new Date(y, m, d, 0, 0, 0).toISOString();
  }
  const match = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (match) {
    const [, ys, mos, ds, hs, mins, ss, z] = match;
    const seconds = ss ? Number(ss) : 0;
    if (z === 'Z') {
      return new Date(Date.UTC(+ys, +mos - 1, +ds, +hs, +mins, seconds)).toISOString();
    }
    return new Date(+ys, +mos - 1, +ds, +hs, +mins, seconds).toISOString();
  }
  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

export function parseVTodos(ics: string): ParsedVTodo[] {
  const lines = unfoldLines(ics);
  const todos: ParsedVTodo[] = [];
  let current: Partial<ParsedVTodo> | null = null;

  for (const line of lines) {
    if (line.toUpperCase() === 'BEGIN:VTODO') {
      current = { categories: [] };
      continue;
    }
    if (line.toUpperCase() === 'END:VTODO') {
      if (current && current.uid && current.title) todos.push(current as ParsedVTodo);
      current = null;
      continue;
    }
    if (!current) continue;

    const prop = splitProperty(line);
    if (!prop) continue;
    const { name, params, value } = prop;

    switch (name) {
      case 'UID':
        current.uid = unescapeText(value).trim();
        break;
      case 'SUMMARY':
        current.title = unescapeText(value).trim();
        break;
      case 'DESCRIPTION':
        current.notes = unescapeText(value);
        break;
      case 'DTSTART': {
        const iso = parseDate(value, params);
        if (iso) current.dtstart = iso;
        break;
      }
      case 'DUE': {
        const iso = parseDate(value, params);
        if (iso) current.due = iso;
        break;
      }
      case 'COMPLETED': {
        const iso = parseDate(value, params);
        if (iso) current.completedAt = iso;
        break;
      }
      case 'PRIORITY': {
        const n = Number(value.trim());
        if (Number.isFinite(n)) current.priority = Math.min(9, Math.max(0, n));
        break;
      }
      case 'STATUS': {
        const status = value.trim().toUpperCase();
        if (status === 'NEEDS-ACTION' || status === 'IN-PROCESS' || status === 'COMPLETED' || status === 'CANCELLED') {
          current.status = status;
        }
        break;
      }
      case 'PERCENT-COMPLETE': {
        const n = Number(value.trim());
        if (Number.isFinite(n)) current.percentComplete = Math.min(100, Math.max(0, n));
        break;
      }
      case 'CATEGORIES':
        current.categories = [...(current.categories ?? []), ...splitTextList(value)];
        break;
      case 'RELATED-TO':
        if (/RELTYPE=PARENT/i.test(params)) current.parentUid = unescapeText(value).trim();
        break;
      case 'SEQUENCE': {
        const n = Number(value.trim());
        if (Number.isFinite(n)) current.sequence = Math.max(0, n);
        break;
      }
      default:
        break;
    }
  }

  return todos;
}
