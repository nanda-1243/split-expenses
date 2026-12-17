/**
 * RFC 4180 CSV with spreadsheet formula-injection protection: text cells that
 * start with = + - @ (or tab/CR) are prefixed with ' so Excel/Sheets show them
 * as text instead of executing them. Numbers are written as-is.
 */
export type CsvCell = string | number | boolean | null | undefined;

export function csvEscape(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let s = value;
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv<T>(rows: T[], columns: { header: string; value: (row: T) => CsvCell }[]): string {
  const lines = [columns.map((c) => csvEscape(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvEscape(c.value(r))).join(','));
  return lines.join('\r\n') + '\r\n';
}
