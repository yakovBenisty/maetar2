/**
 * שורות ההתחשבנות לתצוגה, אחת מתחת לשנייה. כל הסכומים חיוביים והסימן (+ / -) מראה מה מתווסף
 * ומה יורד; ערך שלילי מופיע רק כשהוא אמיתי, למשל יתרה במינוס כי שולם יותר מהמגיע.
 */
export interface SettlementLine {
  sign: '' | '+' | '-' | '=';
  label: string;
  value: number;
  kind?: 'subtotal' | 'balance';
}

/** ביצוע שמעבר לתקציב ההפעלה ולכספי ההורים. מחושב רק מהביצוע, ולא ממה שהמשרד חישב וטרם העביר. */
export const OVERRUN_LABEL = 'חריגה מתקציב';

/** השדות שהתצוגה צריכה. דוחות ישנים נשמרו בלי חלקם, ולכן הם אופציונליים. */
export interface LinesBreakdown {
  incomeTotal: number;
  ministryDeductionsTotal?: number;
  rashutShareEffective: number;
  rashutExpensesTotal: number;
  rashutSplitType?: 'percentage' | 'fixed';
  rashutSplitValue?: number;
  rashutOverheadPct?: number;
  operatorBudget: number;
  operatorExecutionOpeningTotal?: number;
  operatorExpensesTotal: number;
  reservationsTotal: number;
  reservationsInExecution?: number;
  reservationsDeducted?: number;
  overheadPct: number;
  overheadAmount: number;
  executionTotal?: number;
  advancePct: number;
  advanceAmount: number;
  previouslyPaidTotal: number;
  parentPaymentsTotal: number;
  receivablePending?: number;
  calculatedTotal: number;
}

const n0 = (v: number | null | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const pct = (v: number | undefined): string => `${(n0(v) * 100).toFixed(1)}%`;

function rashutLabel(b: LinesBreakdown, own: number): string {
  if (b.rashutSplitType && own > b.rashutExpensesTotal) {
    return `הוצאות רשות (לפי החלק המוצהר: ${b.rashutSplitType === 'percentage' ? pct(b.rashutSplitValue) : 'סכום קבוע'})`;
  }
  return n0(b.rashutOverheadPct) > 0 ? `הוצאות רשות (כולל תקורה ${pct(b.rashutOverheadPct)})` : 'הוצאות רשות';
}

export function settlementLines(b: LinesBreakdown, balanceLabel = 'יתרה לתשלום'): SettlementLine[] {
  const ministry = n0(b.ministryDeductionsTotal);
  const rashutOwn = n0(b.rashutShareEffective) - ministry;
  const opening = n0(b.operatorExecutionOpeningTotal);
  const reservationsIn = n0(b.reservationsInExecution);
  // בדוחות שנשמרו לפני הוספת הפרמטר קוזז הסכום המלא
  const reservationsOut = b.reservationsDeducted ?? n0(b.reservationsTotal);
  const execution = b.executionTotal ?? n0(b.operatorExpensesTotal) + n0(b.overheadAmount);
  const hasExpenses = n0(b.operatorExpensesTotal) !== 0 || reservationsIn !== 0 || opening === 0;

  const executionLines: Omit<SettlementLine, 'sign'>[] = [
    ...(opening !== 0 ? [{ label: 'ביצוע מפעיל, יתרת פתיחה מהגיליון (כולל תקורה)', value: opening }] : []),
    ...(hasExpenses ? [{ label: 'הוצאות מפעיל', value: n0(b.operatorExpensesTotal) }] : []),
    ...(reservationsIn !== 0 ? [{ label: 'שיריונים', value: reservationsIn }] : []),
    ...(hasExpenses ? [{ label: `תקורה (${pct(b.overheadPct)})`, value: n0(b.overheadAmount) }] : []),
    { label: `מקדמה (${pct(b.advancePct)} מיתרת התקציב שטרם בוצעה)`, value: n0(b.advanceAmount) },
  ];

  return [
    { sign: '', label: 'התקבל ממשרד החינוך', value: n0(b.incomeTotal) },
    ...(ministry !== 0 ? [{ sign: '-' as const, label: 'קיזוז הזנה', value: ministry }] : []),
    { sign: '-', label: rashutLabel(b, rashutOwn), value: rashutOwn },
    { sign: '=', label: 'תקציב הפעלה למפעיל', value: n0(b.operatorBudget), kind: 'subtotal' },
    ...executionLines.map((l, i): SettlementLine => ({ sign: i === 0 ? '' : '+', ...l })),
    { sign: '=', label: 'סה"כ מגיע למפעיל', value: execution + n0(b.advanceAmount), kind: 'subtotal' },
    { sign: '-', label: 'שולם', value: n0(b.previouslyPaidTotal) },
    { sign: '-', label: 'כספי הורים', value: n0(b.parentPaymentsTotal) },
    ...(reservationsOut !== 0 ? [{ sign: '-' as const, label: 'קיזוז שיריונים', value: reservationsOut }] : []),
    { sign: '-', label: OVERRUN_LABEL, value: n0(b.receivablePending) },
    { sign: '=', label: balanceLabel, value: n0(b.calculatedTotal), kind: 'balance' },
  ];
}
