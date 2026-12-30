import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSettlement, type SettlementInputTotals, type SettlementParams } from '../lib/settlement.ts';
import { buildIncomeMonths, type IncomeSourceRow } from '../lib/income-months.ts';

const zero = { rashutExpensesTotal: 0, operatorExpensesTotal: 0, reservationsTotal: 0, parentPaymentsTotal: 0, previouslyPaidTotal: 0 };
const nitzanim: SettlementParams = { overheadPct: 0.1, advancePct: 1, rashutOverheadPct: 0.1, reservationsMode: 'expense' };
const camps: SettlementParams = { overheadPct: 0.07, advancePct: 1, reservationsMode: 'expense' };
const summer: SettlementParams = { overheadPct: 0, advancePct: 1, rashutOverheadPct: 0.1, reservationsMode: 'deduct', reservationsDeductPct: 0.5 };

// The balance formulas of the three sheet templates, written independently of the engine. Figures are invented.
const sum = (t: SettlementInputTotals) => t.operatorExpensesTotal + t.reservationsTotal;
function nitzanimSheet(t: SettlementInputTotals, advancePct: number) {
  const share = t.incomeTotal - (t.ministryDeductionsTotal ?? 0) - t.rashutExpensesTotal * 1.1;
  const done = sum(t) * 1.1;
  const advance = share - done > 1 ? (share - done) * advancePct : 0;
  return done + advance - t.previouslyPaidTotal - t.parentPaymentsTotal - Math.max(done - t.parentPaymentsTotal - share, 0);
}
function campSheet(t: SettlementInputTotals) {
  const share = t.incomeTotal - t.rashutExpensesTotal;
  const done = sum(t) * 1.07;
  return done - t.previouslyPaidTotal - t.parentPaymentsTotal - Math.max(done - t.parentPaymentsTotal - share, 0);
}
const over = { incomeTotal: 160000, ministryDeductionsTotal: 110000, rashutExpensesTotal: 12000, operatorExpensesTotal: 94000, reservationsTotal: 1700, parentPaymentsTotal: 41000, previouslyPaidTotal: 45000 };
const under = { ...zero, incomeTotal: 17000, operatorExpensesTotal: 4000, reservationsTotal: 1400 };
const camp = { incomeTotal: 11000, rashutExpensesTotal: 1500, operatorExpensesTotal: 11200, reservationsTotal: 110, parentPaymentsTotal: 2100, previouslyPaidTotal: 9000 };
const cases: [string, number, SettlementInputTotals, SettlementParams][] = [
  ['ניצנים, execution over budget', nitzanimSheet(over, 1), over, nitzanim],
  ['ניצנים, partial advance', nitzanimSheet(under, 0.7), under, { ...nitzanim, advancePct: 0.7 }],
  ['קייטנות', campSheet(camp), camp, { ...camps, advancePct: 0 }],
  ['בית ספר של החופש, reservations at 50%', 21000 - 400 / 2 - 5000, { ...zero, incomeTotal: 21000, reservationsTotal: 400, previouslyPaidTotal: 5000 }, summer],
];
for (const [name, balance, totals, params] of cases) {
  test(`balance matches the sheet formula: ${name}`, () => {
    assert.ok(Math.abs(calculateSettlement(totals, params).calculatedTotal - balance) < 0.01);
  });
}

test('projects without the new parameters keep the previous calculation', () => {
  const b = calculateSettlement({ ...zero, incomeTotal: 1000, rashutExpensesTotal: 100, operatorExpensesTotal: 500, reservationsTotal: 50 }, { overheadPct: 0.1, advancePct: 0 });
  assert.equal(b.operatorBudget, 900);
  assert.equal(b.calculatedTotal, 500);
});

const row = (source: IncomeSourceRow['source'], calcMonth: string, amount: number, label = '', month = '2025-12'): IncomeSourceRow =>
  ({ source, code: '643', month, calcMonth, label, amount, rows: 1 });
// Invented figures: the advance arrives in ידניים and is deducted in the invoices a month later.
const hanuka = [
  row('invoice', '2026-02', 70.5), row('invoice', '2026-03', 500), row('invoice', '2026-01', 14000),
  row('invoice', '2026-01', -13000, 'ניכוי מקדמה'), row('invoice', '2026-04', 900.25), row('invoice', '2026-05', 400),
  row('invoice', '2026-06', 29.25), row('manual', '2025-12', 13000, 'מקדמה ידנית'), row('detail', '2026-06', 16300, 'MUCARIM'),
];
const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 0.01, `${a} != ${b}`);

test('invoices and manual advances against the detail file, over all calculation months', () => {
  const { topics, advances } = buildIncomeMonths(hanuka, ['643'], new Set(['643']));
  const t = topics[0].total;
  near(t.invoices, 15900); near(t.deduction, -13000); near(t.manual, 13000);
  near(t.received, 15900); near(t.gap, 400);
  near(advances[0].open, 0);
});

test('an advance that was not deducted yet is shown as open', () => {
  const { advances } = buildIncomeMonths(hanuka.filter((r) => r.amount > 0), ['643'], new Set());
  near(advances[0].open, 13000);
});

test('other manual payments are shown but not counted, and months add up to the topic', () => {
  const rows = [...hanuka, row('manual', '2026-01', 999, 'מקדמת מערכת'), row('invoice', '2026-02', 100, '', '2026-01')];
  const { total, months } = buildIncomeMonths(rows, ['643'], new Set()).topics[0];
  assert.equal(total.manualOther, 999);
  assert.equal(total.detail, null);
  near(months.reduce((s, m) => s + m.received, 0), total.received);
  near(total.received, 16000);
});
