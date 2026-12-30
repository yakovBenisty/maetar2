// השוואת הכנסות לפי נושא וחודש תחולה: חשבוניות + ידניים מול הקובץ המפורט (מוכרים / מוטבים).
// חישוב טהור, ללא גישה למסד — הנתונים מגיעים מ-lib/income-months-query.ts.

export type IncomeSource = 'invoice' | 'manual' | 'detail';

/** שורות מקור מקובצות לפי נושא, חודש תחולה, חודש חישוב והערה/סוג תשלום. */
export interface IncomeSourceRow {
  source: IncomeSource;
  code: string;
  month: string; // חודש תחולה, YYYY-MM
  calcMonth: string;
  label: string; // הערות בחשבוניות, סוג תשלום בידניים, שם הקובץ במפורט
  amount: number;
  rows: number;
}

export interface MonthLine {
  code: string;
  month: string;
  invoices: number; // כל הפרש_לתשלום, ללא ניכויי מקדמה
  deduction: number; // ניכוי מקדמה בחשבוניות (שלילי)
  manual: number; // "מקדמה ידנית" — נכנסת לסכום
  manualOther: number; // שאר הידניים — מוצגים בלבד
  received: number; // invoices + deduction + manual
  detail: number | null; // null = אין קובץ מפורט לנושא
  gap: number | null; // detail - received: חושב בקובץ המפורט ועוד לא התקבל
  sources: IncomeSourceRow[];
}

export interface AdvanceStatus {
  code: string;
  given: number; // מקדמות שהתקבלו: ידניות + שורות "מקדמה" בחשבוניות
  deducted: number; // ניכויי מקדמה (שלילי)
  open: number;
}

export const isDeduction = (r: IncomeSourceRow) => r.source === 'invoice' && r.label.includes('ניכוי') && r.label.includes('מקדמה');
const isInvoiceAdvance = (r: IncomeSourceRow) => r.source === 'invoice' && r.label.includes('מקדמה') && !isDeduction(r);
/** רק "מקדמה ידנית" מתווספת להכנסה. מקדמת מערכת מופיעה גם בחשבוניות, וספירתה כאן תכפיל אותה. */
export const isCountedManual = (r: IncomeSourceRow) => r.source === 'manual' && r.label.trim() === 'מקדמה ידנית';

function toLine(code: string, month: string, rows: IncomeSourceRow[], hasDetail: boolean): MonthLine {
  const sum = (test: (r: IncomeSourceRow) => boolean) => rows.filter(test).reduce((s, r) => s + r.amount, 0);
  const invoices = sum((r) => r.source === 'invoice' && !isDeduction(r));
  const deduction = sum(isDeduction);
  const manual = sum(isCountedManual);
  const received = invoices + deduction + manual;
  const detail = hasDetail ? sum((r) => r.source === 'detail') : null;
  return {
    code, month, invoices, deduction, manual,
    manualOther: sum((r) => r.source === 'manual' && !isCountedManual(r)),
    received, detail,
    gap: detail === null ? null : detail - received,
    sources: rows,
  };
}

export function buildIncomeMonths(rows: IncomeSourceRow[], codes: string[], codesWithDetail: Set<string>): {
  topics: { total: MonthLine; months: MonthLine[] }[];
  advances: AdvanceStatus[];
} {
  const topics = codes.map((code) => {
    const own = rows.filter((r) => r.code === code);
    const hasDetail = codesWithDetail.has(code);
    const months = [...new Set(own.map((r) => r.month))].sort();
    return {
      total: toLine(code, '', own, hasDetail),
      months: months.map((m) => toLine(code, m, own.filter((r) => r.month === m), hasDetail)),
    };
  });
  const advances = topics
    .map(({ total }) => {
      const given = total.manual + total.sources.filter(isInvoiceAdvance).reduce((s, r) => s + r.amount, 0);
      return { code: total.code, given, deducted: total.deduction, open: given + total.deduction };
    })
    .filter((a) => a.given !== 0 || a.deducted !== 0);
  return { topics, advances };
}
