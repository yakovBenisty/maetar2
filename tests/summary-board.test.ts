import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSettlement, type SettlementInputTotals, type SettlementParams } from '../lib/settlement.ts';
import { boardToCells, buildBoard, type BoardStatus } from '../lib/summary-board.ts';

const project = (name: string, totals: Partial<SettlementInputTotals>, params: Partial<SettlementParams>, pending = 0): BoardStatus => ({
  project: { _id: name, name, operator_name: 'מפעיל', tabar_section: '181' },
  breakdown: calculateSettlement(
    { incomeTotal: 0, rashutExpensesTotal: 0, operatorExpensesTotal: 0, reservationsTotal: 0, parentPaymentsTotal: 0, previouslyPaidTotal: 0, ...totals },
    { overheadPct: 0.1, advancePct: 0, ...params },
  ),
  pendingCharge: pending ? { amount: pending } : null,
});
const statuses = [
  project('א', { incomeTotal: 160000, ministryDeductionsTotal: 110000, rashutExpensesTotal: 12000, operatorExpensesTotal: 94000, reservationsTotal: 1700, parentPaymentsTotal: 41000, previouslyPaidTotal: 45000 }, { rashutOverheadPct: 0.1, reservationsMode: 'expense' }),
  project('ב', { incomeTotal: 21000.1, reservationsTotal: 400, previouslyPaidTotal: 5000 }, { advancePct: 1, reservationsMode: 'deduct', reservationsDeductPct: 0.5 }, 700),
];
const board = buildBoard(statuses);
const column = (i: number) => Object.fromEntries(board.map((r) => [r.label, r.values[i]]));

test('the rows of every column add up to its balance, as in the sheet', () => {
  statuses.forEach((s, i) => {
    const c = column(i);
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.001, `${a} != ${b}`);
    near(c['סה"כ התקבל ברשות'] - c['- הוצאות רשות'], c['סה"כ תקציב הפעלה למפעיל']);
    near(c['סה"כ לתשלום בגין ביצוע ותקורה'] + c['+ סה"כ לתשלום עבור מקדמה'] - c['- סה"כ שולם'] - c['- קיזוז עבור שיריונים'] - c['- קיזוז כספי הורים'] - c['- חריגה מתקציב'], c['סה"כ יתרה לתשלום']);
    assert.equal(c['סה"כ יתרה לתשלום'], s.breakdown.calculatedTotal);
  });
});

test('totals are the sum of the columns, negative balances included', () => {
  for (const r of board) assert.equal(r.total, r.values[0] + r.values[1]);
  assert.ok(column(0)['סה"כ יתרה לתשלום'] < 0);
});

test('Excel cells: numbers stay numbers, one column per project plus the total', () => {
  const cells = boardToCells(statuses, 'כותרת');
  assert.deepEqual(cells[2], ['פרוט', 'א', 'ב', 'סה"כ']);
  assert.equal(cells[3][2], 21000.1);
  assert.deepEqual(cells.at(-1), ['סעיף', '181', '181', '']);
  assert.ok(cells.slice(2).every((r) => r.length === 4));
});

test('no projects', () => { assert.ok(buildBoard([]).every((r) => r.total === 0)); });
