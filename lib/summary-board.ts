import type { SettlementBreakdown } from './settlement.ts';
import { OVERRUN_LABEL } from './settlement-lines.ts';

/** לוח הריכוז: פרויקט בכל עמודה, באותן שורות ובאותו סדר של לשונית "עדכני" בגיליון הסיכום. הסכומים חיוביים, והסימן בתווית מראה מה מתווסף ומה יורד. */
export interface BoardProject {
  _id: string;
  name: string;
  operator_name: string;
  tabar_section: string;
}
export interface BoardStatus {
  project: BoardProject;
  breakdown: SettlementBreakdown;
  pendingCharge: { amount: number } | null;
}

interface RowSpec {
  label: string;
  value: (s: BoardStatus) => number;
  kind?: 'total' | 'balance' | 'info';
}

const ROWS: RowSpec[] = [
  { label: 'סה"כ התקבל ברשות', value: (s) => s.breakdown.incomeTotal },
  { label: '- הוצאות רשות', value: (s) => s.breakdown.rashutShareEffective },
  { label: 'סה"כ תקציב הפעלה למפעיל', value: (s) => s.breakdown.operatorBudget, kind: 'total' },
  { label: 'סה"כ לתשלום בגין ביצוע ותקורה', value: (s) => s.breakdown.executionTotal },
  { label: '+ סה"כ לתשלום עבור מקדמה', value: (s) => s.breakdown.advanceAmount },
  { label: '- סה"כ שולם', value: (s) => s.breakdown.previouslyPaidTotal },
  { label: '- קיזוז עבור שיריונים', value: (s) => s.breakdown.reservationsDeducted },
  { label: '- קיזוז כספי הורים', value: (s) => s.breakdown.parentPaymentsTotal },
  { label: `- ${OVERRUN_LABEL}`, value: (s) => s.breakdown.receivablePending },
  { label: 'סה"כ יתרה לתשלום', value: (s) => s.breakdown.calculatedTotal, kind: 'balance' },
  // לא קיים בגיליון: חלק מהיתרה שכבר הוצאה עליו הודעת חיוב
  { label: 'מתוך היתרה: ממתין לאישור תשלום או קיזוז', value: (s) => s.pendingCharge?.amount ?? 0, kind: 'info' },
];

export interface BoardRow {
  label: string;
  kind?: RowSpec['kind'];
  values: number[];
  total: number;
}

export function buildBoard(statuses: BoardStatus[]): BoardRow[] {
  return ROWS.map(({ label, value, kind }) => {
    const values = statuses.map(value);
    return { label, kind, values, total: values.reduce((sum, v) => sum + v, 0) };
  });
}

/** תאי הלוח לייצוא ל-Excel. הסכומים נשמרים כמספרים, מעוגלים לאגורות. */
export function boardToCells(statuses: BoardStatus[], title: string): (string | number)[][] {
  const cents = (n: number) => Math.round(n * 100) / 100;
  return [
    [title],
    [],
    ['פרוט', ...statuses.map((s) => s.project.name), 'סה"כ'],
    ...buildBoard(statuses).map((r) => [r.label, ...r.values.map(cents), cents(r.total)]),
    ['סעיף', ...statuses.map((s) => s.project.tabar_section), ''],
  ];
}
