// חישובי הדשבורד. חישוב טהור, ללא גישה למסד: הנתונים מגיעים מ-/api/dashboard/stats ומ-/api/settlement/dashboard.

/** סכום החשבוניות של חודש חישוב אחד. ym הוא YYYYMM. */
export interface InvoiceMonth {
  ym: number;
  total: number;
  /** שורות חשבונית עם סכום שונה מאפס; 0 = לא נקלט כסף בחודש הזה */
  paidRows: number;
}

export const ymLabel = (ym: number) => `${String(ym % 100).padStart(2, '0')}/${Math.floor(ym / 100)}`;

const previousMonth = (ym: number) => (ym % 100 === 1 ? ym - 89 : ym - 1);

/** 12 חודשים רצופים שמסתיימים בחודש האחרון שנקלטו בו כספים, מהישן לחדש. חודש בלי חשבוניות מופיע עם 0. */
export function lastTwelveMonths(months: InvoiceMonth[]): InvoiceMonth[] {
  const paid = months.filter((m) => m.paidRows > 0);
  if (paid.length === 0) return [];
  const byMonth = new Map(paid.map((m) => [m.ym, m]));
  const out: InvoiceMonth[] = [];
  for (let ym = Math.max(...byMonth.keys()); out.length < 12; ym = previousMonth(ym)) {
    out.unshift(byMonth.get(ym) ?? { ym, total: 0, paidRows: 0 });
  }
  return out;
}

export interface OperatorBalance {
  /** ריק = פרויקטים שלא הוגדר להם מפעיל */
  operator: string;
  balance: number;
  projects: number;
  /** פרויקטים שהיתרה שלהם במינוס */
  negativeProjects: number;
  /** חלק מהיתרה שכבר הוצאה עליו הודעת חיוב וממתין לאישור תשלום או קיזוז; שלילי בהודעת קיזוז */
  pending: number;
}

interface ProjectBalance {
  project: { operator_name: string };
  breakdown: { calculatedTotal: number };
  pendingCharge: { amount: number } | null;
}

/** יתרת כל הפרויקטים הפתוחים לכל מפעיל, כולל יתרות במינוס. פרויקטים ללא מפעיל בסוף. */
export function operatorBalances(statuses: ProjectBalance[]): OperatorBalance[] {
  const byOperator = new Map<string, OperatorBalance>();
  for (const s of statuses) {
    const operator = s.project.operator_name;
    const row = byOperator.get(operator) ?? { operator, balance: 0, projects: 0, negativeProjects: 0, pending: 0 };
    row.balance += s.breakdown.calculatedTotal;
    row.projects += 1;
    if (Math.round(s.breakdown.calculatedTotal) < 0) row.negativeProjects += 1;
    row.pending += s.pendingCharge?.amount ?? 0;
    byOperator.set(operator, row);
  }
  return [...byOperator.values()].sort((a, b) => Number(!a.operator) - Number(!b.operator) || a.operator.localeCompare(b.operator, 'he'));
}

/** ערך הסינון "ללא מפעיל" בלוח הריכוז */
export const NO_OPERATOR = '__none__';

/** הקישורים מהכרטיסים. המסכים קוראים את הפרמטרים בטעינה. */
export const links = {
  income: (from: number, to = from) => `/reports/income?from=${from}&to=${to}`,
  run: (runId: string) => `/prepare?run=${encodeURIComponent(runId)}`,
  operator: (name: string) => `/settlement/dashboard?operator=${encodeURIComponent(name || NO_OPERATOR)}`,
};
