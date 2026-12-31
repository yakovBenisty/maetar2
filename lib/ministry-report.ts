// קובץ הדיווח הכספי למשרד החינוך ("דוח ביצוע"). למידע בלבד — אינו נכנס לחישוב ההתחשבנות.
import type { ParsedTable } from './expense-parse.ts';

export const REPORT_FIELDS = {
  activity: { label: 'סוג פעילות', names: ['תיאור סוג פעילות ניצנים', 'תיאור סוג פעילות'] },
  topic: { label: 'נושא', names: ['תיאור נושא', 'נושא'] },
  section: { label: 'סעיף', names: ['תיאור סעיף', 'סעיף'] },
  value: { label: 'ערך לדוח הכספי', names: ['ערך לדוח הכספי', 'ערך לדוח', 'ערך'] },
  note: { label: 'הערה', names: ['הערה (עד 150 תווים)', 'הערה', 'הערות'] },
} as const;

export type ReportField = keyof typeof REPORT_FIELDS;
export type ReportRow = Record<ReportField, string>;
export const REPORT_FIELD_NAMES = Object.keys(REPORT_FIELDS) as ReportField[];
export const MAX_REPORT_ROWS = 5000;

/** null = זה לא קובץ דיווח למשרד: חובה עמודת סעיף ועמודת ערך. */
export function parseMinistryReport(table: ParsedTable): ReportRow[] | null {
  const column = (field: ReportField) => REPORT_FIELDS[field].names.find((n) => table.headers.includes(n));
  if (!column('section') || !column('value')) return null;
  return table.rows
    .map((row) => Object.fromEntries(REPORT_FIELD_NAMES.map((f) => [f, column(f) ? String(row[column(f)!] ?? '').trim() : ''])) as ReportRow)
    .filter((r) => r.section || r.value);
}
