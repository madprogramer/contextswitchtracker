export type CsvCell = string | number | boolean | null | undefined;

function escapeCell(value: CsvCell): string {
  if (value == null) return '';
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Builds an RFC 4180 CSV string (CRLF line endings).
 * Values containing separators, quotes, or newlines are quoted/escaped.
 */
export function toCSV(rows: CsvCell[][]): string {
  return rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
}

/**
 * CSV with a UTF-8 BOM, which is what Excel needs to detect encoding
 * when opening a file directly (e.g. accented metric names/notes).
 */
export function toExcelCSV(rows: CsvCell[][]): string {
  return '\ufeff' + toCSV(rows);
}

export function downloadTextFile(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
