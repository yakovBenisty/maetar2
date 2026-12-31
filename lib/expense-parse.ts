// קריאת קבצי הוצאות של הספק (Excel / CSV / הדבקה מגיליון) לשורות אחידות. ללא תלות בדפדפן או במסד.

export interface ParsedTable {
  headers: string[];
  rows: Record<string, unknown>[];
}

/** סכום כפי שמופיע בגיליונות: "1,234.50", "₪ 1,234", "(500)", "500-". null = לא מספר. */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value ?? '').replace(/[\s,₪\u200e\u200f\u202a-\u202e]/g, '').replace(/\u2212/g, '-');
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  if (/^[^-].*-$/.test(s)) { sign = -1; s = s.slice(0, -1); }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return sign * Number(s);
}

const pad = (n: number) => String(n).padStart(2, '0');

function isoDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** תאריך בפורמט ישראלי, ISO, או מספר סידורי של Excel — ל-YYYY-MM-DD. null = לא תאריך. */
export function parseDate(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : isoDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  const s = String(value ?? '').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
  if (m) return isoDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}

/** חודש שכר ל-YYYY-MM אם אפשר לזהות אותו; אחרת הטקסט כמו שהוא (למשל "3"). */
export function parseMonth(value: unknown): string {
  const full = parseDate(value);
  if (full) return full.slice(0, 7);
  const s = String(value ?? '').trim();
  let m = s.match(/^(\d{1,2})[./-](\d{4}|\d{2})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${pad(+m[1])}`;
  m = s.match(/^(\d{4})[./-](\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad(+m[2])}`;
  return s;
}

const filled = (v: unknown) => String(v ?? '').trim() !== '';

/** מטריצת תאים לטבלה. שורת הכותרת = הראשונה עם 2 תאים מלאים לפחות; כותרות כפולות מקבלות מספר. */
export function toTable(matrix: unknown[][]): ParsedTable {
  const headerIdx = matrix.findIndex((row) => row.filter(filled).length >= 2);
  if (headerIdx < 0) return { headers: [], rows: [] };
  const body = matrix.slice(headerIdx + 1).filter((row) => row.some(filled));
  const width = Math.max(matrix[headerIdx].length, ...body.map((r) => r.length));

  const seen = new Map<string, number>();
  const names: (string | null)[] = [];
  for (let i = 0; i < width; i++) {
    const raw = String(matrix[headerIdx][i] ?? '').trim();
    if (!raw && !body.some((r) => filled(r[i]))) { names.push(null); continue; }
    const base = raw || `עמודה ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    names.push(n === 1 ? base : `${base} (${n})`);
  }
  const rows = body.map((r) => Object.fromEntries(names.flatMap((h, i) => (h ? [[h, r[i] ?? '']] : []))));
  return { headers: names.filter((h): h is string => h !== null), rows };
}

/** טקסט שהועתק מגיליון (עמודות מופרדות בטאב, תאים מרובי שורות במרכאות). */
export function parsePasted(text: string): ParsedTable {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return toTable(rows);
}

export type ExpenseNature = 'salary' | 'invoice' | 'other';

export interface KeyFields {
  nature: ExpenseNature;
  date?: string | null;
  amount?: number | null;
  description?: string;
  invoice_number?: string;
  tax_id?: string;
  tz?: string;
  salary_month?: string;
}

/**
 * מזהה המסמך של השורה: שכר = ת.ז + חודש עבודה, חשבונית = מספר + תאריך. הוא מזהה *מסמך* ולא
 * שורה: תלוש אחד מתפרס על כמה סעיפים וחשבונית אחת על כמה חשבונות נגדיים, ולכן כמה שורות
 * באותה טעינה חולקות מזהה — ראו planUpload.
 */
export function buildRowKey(row: KeyFields): { key: string; error?: string } {
  if (row.amount == null || !Number.isFinite(row.amount)) return { key: '', error: 'סכום חסר או לא מספרי' };
  if (row.nature === 'salary') {
    if (!row.tz || !row.salary_month) return { key: '', error: 'שורת שכר חייבת ת.ז וחודש עבודה' };
    return { key: `salary|${row.tz}|${row.salary_month}` };
  }
  if (row.nature === 'invoice') {
    if (!row.invoice_number || !row.date) return { key: '', error: 'שורת חשבונית חייבת מספר חשבונית ותאריך' };
    return { key: `invoice|${row.invoice_number}|${row.date}` };
  }
  if (!row.description) return { key: '', error: 'שורה כללית חייבת פרוט' };
  return { key: `other|${row.date ?? ''}|${row.description}|${row.amount}` };
}

export type RowStatus = 'imported' | 'skipped' | 'replaced' | 'invalid';
export interface RowPlan {
  key: string;
  status: RowStatus;
  error?: string;
  warning?: string;
}

/** אותו מספר ותאריך אצל שני ספקים שונים הם שני מסמכים, לא כפילות. ספק חסר נחשב תואם. */
export const sameSupplier = (a?: string, b?: string) => !a || !b || a === b;

/**
 * החלטה לכל שורה. כפילות נבדקת רק מול מה שכבר נטען בעבר (existing): שורות שחולקות מזהה
 * באותה טעינה הן פירוט של אותו מסמך וכולן נקלטות.
 */
export function planUpload(rows: KeyFields[], existing: { key: string; tax_id?: string }[], replace: boolean): RowPlan[] {
  const suppliers = new Map<string, Set<string>>();
  const note = (key: string, tax?: string) => suppliers.set(key, (suppliers.get(key) ?? new Set()).add(tax ?? ''));
  existing.forEach((e) => note(e.key, e.tax_id));
  const known = new Map([...suppliers].map(([k, v]) => [k, [...v]]));

  const keys = rows.map((row) => {
    const k = buildRowKey(row);
    if (k.key) note(k.key, row.tax_id);
    return k;
  });
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const { key, error } = keys[i];
    if (error) return { key: '', status: 'invalid', error };
    const line = [key, row.tax_id, row.amount, row.description].join('|');
    const repeated = seen.has(line);
    seen.add(line);
    const named = [...suppliers.get(key)!].filter(Boolean);
    const warning = [
      row.nature === 'invoice' && named.length > 1 && `חשבונית ${row.invoice_number} מופיעה באותו תאריך אצל כמה ספקים`,
      repeated && 'שורה זהה לגמרי מופיעה פעמיים בקובץ',
    ].filter(Boolean).join('; ');
    const exists = (known.get(key) ?? []).some((tax) => sameSupplier(tax, row.tax_id));
    return { key, status: !exists ? 'imported' : replace ? 'replaced' : 'skipped', ...(warning ? { warning } : {}) };
  });
}

/** קטגוריה שאינה מתאימה לאזור הדיווח, למשל חשבונית שמסומנת כשכר. null = אין סתירה. */
export function categoryMismatch(nature: ExpenseNature, category: string): string | null {
  const c = category.trim();
  if (nature === 'invoice' && c === 'שכר') return 'הקטגוריה היא "שכר" אבל אזור הדיווח הוא חשבוניות';
  if (nature === 'salary' && ['רכש', 'חוגים', 'אבטחה', 'הזנה'].includes(c)) return `הקטגוריה היא "${c}" אבל אזור הדיווח הוא תלושי שכר`;
  return null;
}
