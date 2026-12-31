import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastTwelveMonths, links, operatorBalances, ymLabel } from '../lib/dashboard.ts';

const month = (ym: number, total: number, paidRows = 1) => ({ ym, total, paidRows });

test('twelve consecutive months end at the last month with money, across a year boundary', () => {
  const months = lastTwelveMonths([month(202602, 100), month(202512, 50), month(202501, 7), month(202603, 0, 0)]);
  assert.equal(months.length, 12);
  assert.equal(months[0].ym, 202503); // 202501 is outside the window
  assert.equal(months[11].ym, 202602); // 202603 has rows but no money
  assert.deepEqual(months.filter((m) => m.total).map((m) => m.ym), [202512, 202602]);
  assert.deepEqual(months.map((m) => m.ym).slice(8), [202511, 202512, 202601, 202602]);
});

test('a month whose payments cancel out still counts as a month with money', () => {
  assert.equal(lastTwelveMonths([month(202601, 5), month(202602, 0, 2)])[11].ym, 202602);
});

test('no invoices, no months', () => {
  assert.deepEqual(lastTwelveMonths([]), []);
});

test('operator balance adds every project, including negative ones', () => {
  const status = (operator_name: string, calculatedTotal: number, pending = 0) => ({
    project: { operator_name }, breakdown: { calculatedTotal }, pendingCharge: pending ? { amount: pending } : null,
  });
  assert.deepEqual(operatorBalances([status('', 1), status('ב', 100, 40), status('א', 10), status('ב', -30)]), [
    { operator: 'א', balance: 10, projects: 1, negativeProjects: 0, pending: 0 },
    { operator: 'ב', balance: 70, projects: 2, negativeProjects: 1, pending: 40 },
    { operator: '', balance: 1, projects: 1, negativeProjects: 0, pending: 0 },
  ]);
});

test('labels and links', () => {
  assert.equal(ymLabel(202609), '09/2026');
  assert.equal(links.income(202609), '/reports/income?from=202609&to=202609');
  assert.equal(links.operator(''), '/settlement/dashboard?operator=__none__');
  assert.equal(new URL(links.operator('א & ב'), 'http://x').searchParams.get('operator'), 'א & ב');
});
