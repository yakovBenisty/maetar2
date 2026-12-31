import type { Db, Document } from 'mongodb';
import { buildRowKey, sameSupplier, type KeyFields } from './expense-parse';
import type { ExpenseKind } from '@/app/api/expenses/mappings/route';

const KIND_NAMES: Record<ExpenseKind, string> = {
  operator_expense: 'הוצאות מפעיל',
  rashut_expense: 'הוצאות רשות',
  reservation: 'שיריונים',
  parent_payment: 'כספי הורים',
};

/** המזהה מחושב מהשדות ולא מ-row_key השמור: שורות ישנות נשמרו עם מזהה לפי ספק במקום תאריך. */
export const existingKey = (e: Document) =>
  buildRowKey({ ...(e as unknown as KeyFields), date: e.date instanceof Date ? e.date.toISOString().slice(0, 10) : null }).key;

/**
 * אזהרות לשורות שהמסמך שלהן מופיע גם בסוג הוצאה אחר או בפרויקט אחר. אזהרה ולא חסימה: עובד
 * יכול לקבל שכר משני פרויקטים באותו חודש, ושיריון הופך בסוף לחשבונית.
 */
export async function findElsewhere(
  db: Db,
  projectId: string,
  kind: ExpenseKind,
  rows: { key: string; tax_id?: string; row: KeyFields }[],
  /** null = מנהל, רואה את כל הפרויקטים */
  operatorEmail: string | null,
): Promise<Map<string, string>> {
  const invoices = [...new Set(rows.filter((r) => r.key && r.row.nature === 'invoice').map((r) => r.row.invoice_number!))];
  const workers = [...new Set(rows.filter((r) => r.key && r.row.nature === 'salary').map((r) => r.row.tz!))];
  const or = [
    ...(invoices.length ? [{ nature: 'invoice', invoice_number: { $in: invoices } }] : []),
    ...(workers.length ? [{ nature: 'salary', tz: { $in: workers } }] : []),
  ];
  const warnings = new Map<string, string>();
  if (or.length === 0) return warnings;

  const others = await db
    .collection('EXPENSE_ENTRIES')
    .find({ $and: [{ $or: or }, { $or: [{ project_id: { $ne: projectId } }, { kind: { $ne: kind } }] }] }, { projection: { raw: 0 } })
    .toArray();
  const byKey = new Map<string, Document[]>();
  for (const e of others) byKey.set(existingKey(e), [...(byKey.get(existingKey(e)) ?? []), e]);
  const projects = await db.collection('PROJECTS').find({}, { projection: { name: 1, operator_emails: 1 } }).toArray();
  const names = new Map(
    projects
      .filter((p) => operatorEmail === null || (p.operator_emails ?? []).includes(operatorEmail))
      .map((p) => [String(p._id), String(p.name)]),
  );

  for (const { key, tax_id, row } of rows) {
    if (!key || warnings.has(key)) continue;
    const matches = (byKey.get(key) ?? []).filter((e) => {
      if (row.nature === 'invoice') return sameSupplier(e.tax_id, tax_id);
      // חודש בלי שנה ("3") אינו מזהה מסמך בין פרויקטים של שנים שונות
      return e.project_id === projectId || /^\d{4}-\d{2}$/.test(row.salary_month ?? '');
    });
    if (matches.length === 0) continue;
    const places = new Set(matches.map((e) =>
      e.project_id !== projectId ? (names.has(e.project_id) ? `בפרויקט "${names.get(e.project_id)}"` : 'בפרויקט אחר')
      : operatorEmail !== null && !['operator_expense', 'reservation'].includes(e.kind) ? 'בסוג הוצאה אחר'
      : `ב${KIND_NAMES[e.kind as ExpenseKind]}`));
    warnings.set(key, `המסמך מופיע גם ${[...places].join(', ')}`);
  }
  return warnings;
}
