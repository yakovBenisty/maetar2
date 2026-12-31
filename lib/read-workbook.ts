import { toTable, type ParsedTable } from './expense-parse';

/** קורא קובץ Excel/CSV בדפדפן ומחזיר את הלשוניות שיש בהן נתונים. */
export async function readWorkbook(file: File): Promise<{ name: string; table: ParsedTable }[]> {
  const XLSX = await import('xlsx');
  const wb = file.name.toLowerCase().endsWith('.csv')
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const tables = wb.SheetNames
    .map((name) => ({ name, table: toTable(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '' })) }))
    .filter((t) => t.table.rows.length > 0);
  if (tables.length === 0) throw new Error('לא נמצאו שורות בקובץ');
  return tables;
}
