import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSettlement, type SettlementInputTotals, type SettlementParams } from '../lib/settlement.ts';
import { OVERRUN_LABEL, settlementLines, type SettlementLine } from '../lib/settlement-lines.ts';

const calc = (totals: Partial<SettlementInputTotals>, params: Partial<SettlementParams> = {}) => calculateSettlement(
  { incomeTotal: 0, rashutExpensesTotal: 0, operatorExpensesTotal: 0, reservationsTotal: 0, parentPaymentsTotal: 0, previouslyPaidTotal: 0, ...totals },
  { overheadPct: 0.1, advancePct: 0, ...params },
);
const cases = {
  overrun: calc({ incomeTotal: 1000, ministryDeductionsTotal: 300, rashutExpensesTotal: 100, operatorExpensesTotal: 900, parentPaymentsTotal: 200, previouslyPaidTotal: 700 }),
  advance: calc({ incomeTotal: 1000, operatorExpensesTotal: 100, reservationsTotal: 40, previouslyPaidTotal: 50 }, { advancePct: 0.5, reservationsDeductPct: 0.5 }),
  opening: calc({ incomeTotal: 5000, operatorExecutionOpeningTotal: 800, operatorExpensesTotal: 100, reservationsTotal: 60 }, { reservationsMode: 'expense', rashutSplitType: 'percentage', rashutSplitValue: 0.3 }),
};

/** מחשב כל שורת "=" מהשורות שמעליה, כמו שקורא אדם. */
function checkSums(lines: SettlementLine[]) {
  let sum = 0;
  for (const l of lines) {
    if (l.sign === '') sum = l.value;
    else if (l.sign === '+') sum += l.value;
    else if (l.sign === '-') sum -= l.value;
    else assert.ok(Math.abs(sum - l.value) < 0.001, `${l.label}: ${sum} != ${l.value}`);
  }
}

test('every total equals the signed lines above it', () => {
  for (const b of Object.values(cases)) checkSums(settlementLines(b));
});

test('paid and deducted amounts are positive; only an overpaid balance is negative', () => {
  const lines = settlementLines(cases.overrun);
  assert.deepEqual(lines.filter((l) => l.value < 0).map((l) => l.kind), ['balance']);
  assert.equal(lines.find((l) => l.label === 'שולם')?.value, 700);
});

test('one overrun line, and nothing about money the ministry has not sent', () => {
  const lines = settlementLines(cases.overrun);
  // 990 execution - 200 parents - 600 budget
  assert.ok(Math.abs(lines.find((l) => l.label === OVERRUN_LABEL)!.value - 190) < 0.001);
  assert.ok(lines.every((l) => !l.label.includes('התקבלו')));
});
