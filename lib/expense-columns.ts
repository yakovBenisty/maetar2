// זיהוי אוטומטי של עמודות בקובצי הוצאות של ספקים: קודם לפי שם העמודה, ואז אימות לפי התוכן.
import { parseAmount, parseDate, type ExpenseNature, type ParsedTable } from './expense-parse.ts';

export type FieldName = 'amount' | 'date' | 'description' | 'invoice_number' | 'tax_id' | 'tz' | 'salary_month';
export type ColumnMap = Partial<Record<FieldName, string>>;

export interface FieldSpec {
  name: FieldName;
  label: string;
  required: boolean;
}

/** השדות בכל אזור דיווח. שדות החובה הם המזהה של השורה והסכום. */
export const FIELDS: Record<ExpenseNature, FieldSpec[]> = {
  salary: [
    { name: 'tz', label: 'ת.ז עובד', required: true },
    { name: 'salary_month', label: 'חודש עבודה', required: true },
    { name: 'amount', label: 'עלות', required: true },
    { name: 'description', label: 'פרוט', required: false },
  ],
  invoice: [
    { name: 'invoice_number', label: 'מספר חשבונית / הזמנה', required: true },
    { name: 'date', label: 'תאריך', required: true },
    { name: 'amount', label: 'סכום', required: true },
    { name: 'tax_id', label: 'מספר ספק / ח.פ', required: false },
    { name: 'description', label: 'פרוט', required: false },
  ],
  other: [
    { name: 'description', label: 'פרוט', required: true },
    { name: 'amount', label: 'סכום', required: true },
    { name: 'date', label: 'תאריך', required: false },
  ],
};

// לפי סדר עדיפות. השמות נלקחו מקובצי הספקים ומכרטסות הנהלת החשבונות הקיימים.
const TZ = ['מספר זהות', 'תעודת זהות', 'ת.ז', 'תז', 'מס זהות', 'זהות'];
const MONTH = ['חודש עבודה', 'חודש שכר', 'חודש', 'תקופה'];
const COST = ['עלות עובד', 'עלות מעביד', 'סהכ עלות', 'עלות כוללת', 'עלות'];
const INVOICE_NO = ['מס חשבונית', 'מספר חשבונית', 'חשבונית', 'מס מסמך', 'מספר מסמך', 'אסמכתא'];
const ORDER_NO = ['מס הזמנה', 'מספר הזמנה', 'הזמנה'];
const DATE = ['תאריך חשבונית', 'תאריך מסמך', 'תאריך הזמנה', 'תאריך'];
const SUPPLIER = ['חפ', 'עוסק מורשה', 'מספר ספק', 'מס ספק', 'ספק', 'מספר'];
const SUM = ['כולל מעמ', 'סכום כולל מעמ', 'סהכ כולל מעמ', 'סכום לתשלום', 'סכום', 'סהכ'];
const DETAILS = ['פרטים/הערות', 'פרטים', 'פרוט', 'פירוט', 'תיאור', 'תאור', 'הערות', 'שם ספק', 'שם'];

const NAMES: Record<ExpenseNature, Partial<Record<FieldName, string[]>>> = {
  salary: { tz: TZ, salary_month: MONTH, amount: COST, description: ['תאור סעיף', 'תיאור סעיף', ...DETAILS] },
  invoice: { invoice_number: [...INVOICE_NO, ...ORDER_NO], date: DATE, amount: SUM, tax_id: SUPPLIER, description: DETAILS },
  other: { amount: SUM, date: DATE, description: DETAILS },
};
/** בשיריונים המזהה הוא מספר ההזמנה, והסכום הוא היתרה הפתוחה (כמו בגיליונות). */
const RESERVATION_NAMES: Partial<Record<FieldName, string[]>> = {
  ...NAMES.invoice,
  invoice_number: [...ORDER_NO, ...INVOICE_NO],
  amount: ['פתוח', 'יתרה פתוחה', ...SUM],
};

const clean = (s: string) => s.replace(/["'`׳״.\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
const text = (v: unknown) => String(v ?? '').trim();

const VALID: Partial<Record<FieldName, (v: unknown) => boolean>> = {
  amount: (v) => parseAmount(v) !== null,
  date: (v) => parseDate(v) !== null,
  tz: (v) => /^\d{5,9}$/.test(text(v).replace(/-/g, '')),
};

function contentFits(table: ParsedTable, field: FieldName, column: string): boolean {
  const values = table.rows.map((r) => r[column]).filter((v) => text(v) !== '').slice(0, 200);
  if (values.length === 0) return false;
  const valid = VALID[field];
  return !valid || values.filter(valid).length / values.length >= 0.6;
}

export interface Detection {
  columns: ColumnMap;
  /** שדות שזוהו לפי שם חלקי בלבד — כדאי שהמשתמש יוודא */
  uncertain: FieldName[];
  missing: FieldName[];
}

export function detectColumns(table: ParsedTable, nature: ExpenseNature, isReservation = false): Detection {
  const names = isReservation && nature === 'invoice' ? RESERVATION_NAMES : NAMES[nature];
  const headers = table.headers.map((h) => ({ raw: h, name: clean(h) }));
  const columns: ColumnMap = {};
  const uncertain: FieldName[] = [];
  const used = new Set<string>();

  for (const partial of [false, true]) {
    for (const { name: field } of FIELDS[nature]) {
      if (columns[field]) continue;
      const match = (names[field] ?? [])
        .map(clean)
        .flatMap((n) => headers.filter((h) => (partial ? n.length >= 3 && h.name.includes(n) : h.name === n)))
        .find((h) => !used.has(h.raw) && contentFits(table, field, h.raw));
      if (!match) continue;
      columns[field] = match.raw;
      used.add(match.raw);
      if (partial) uncertain.push(field);
    }
  }
  return { columns, uncertain, missing: FIELDS[nature].filter((f) => f.required && !columns[f.name]).map((f) => f.name) };
}

/** האזור שהקובץ מתאים לו: זה שכל שדות החובה שלו זוהו. חודש יכול להגיע מהמשתמש ולכן לא נדרש. */
export function detectNature(table: ParsedTable): ExpenseNature | null {
  for (const nature of ['salary', 'invoice'] as const) {
    if (detectColumns(table, nature).missing.every((f) => f === 'salary_month')) return nature;
  }
  return null;
}

export const headerSignature = (headers: string[]) => headers.map(clean).sort().join('|').slice(0, 1000);
