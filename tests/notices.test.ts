import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNotices, type NoticeRun } from '../lib/notices.ts';
import { noticeDocument } from '../lib/notice-document.ts';
import { calculateSettlement } from '../lib/settlement.ts';

const breakdown = (incomeTotal: number, previouslyPaidTotal: number) => calculateSettlement(
  { incomeTotal, rashutExpensesTotal: 0, operatorExpensesTotal: incomeTotal, reservationsTotal: 0, parentPaymentsTotal: 0, previouslyPaidTotal },
  { overheadPct: 0, advancePct: 0 },
);

const run = (notice_id: string, project_id: string, suggested_amount: number, status: NoticeRun['status'], created_at = '2027-01-01'): NoticeRun =>
  ({ _id: `${notice_id}${project_id}`, notice_id, operator_name: 'מפעיל', project_id, breakdown: breakdown(suggested_amount + 2000, 2000), suggested_amount, paid_total: status === 'paid' ? suggested_amount : 0, status, created_at, created_by: 'x' });
const projects = new Map([['a', { name: 'א', budget_year: 'תשפו', tabar_section: '1' }]]);

test('one line per project with its own sign, and a net total', () => {
  const [n] = buildNotices([run('1', 'a', 1000.1, 'pending'), run('1', 'b', -300.2, 'pending')], projects);
  assert.deepEqual(n.lines.map((l) => l.amount), [1000.1, -300.2]);
  assert.equal(n.total, 699.9);
  assert.equal(n.lines[0].name, 'א');
});

test('newest first; a notice with only some lines paid is partly paid', () => {
  const list = buildNotices([run('1', 'a', 5, 'paid'), run('1', 'b', -5, 'pending'), run('2', 'a', 7, 'paid', '2027-02-01')], projects);
  assert.deepEqual(list.map((n) => [n._id, n.status, n.total]), [['2', 'paid', 7], ['1', 'partial', 0]]);
});

test('the printed document keeps the rows of the sheet, one column per project plus a total', () => {
  const doc = noticeDocument(buildNotices([run('1', 'a', 1000.5, 'pending'), run('1', 'b', -300, 'pending')], projects)[0]);
  assert.deepEqual(doc.rows.map((r) => r.label), [
    'סה"כ התקבל ברשות', 'הוצאות רשות', 'סה"כ תקציב הפעלה למפעיל', 'סה"כ לתשלום בגין ביצוע ותקורה', 'סה"כ לתשלום עבור מקדמה',
    'סה"כ שולם', 'קיזוז עבור שיריונים', 'קיזוז כספי הורים', 'חריגה מתקציב', 'סה"כ יתרה לתשלום',
  ]);
  assert.deepEqual(doc.rows.at(-1)!.values, ['1,000.50', '-300', '700.50']);
  assert.deepEqual(doc.bookkeeping[1].values, ['1,000.50', '-300']);
  assert.equal(doc.transfer, '700.50');
  assert.ok(doc.request.includes('ולהכין תשלום'));
});

test('a notice with a negative total does not ask for a payment', () => {
  const doc = noticeDocument(buildNotices([run('1', 'a', -300, 'pending')], projects)[0]);
  assert.ok(!doc.request.includes('תשלום'));
});

test('a line paid with a smaller amount makes the notice partly paid', () => {
  const [n] = buildNotices([{ ...run('1', 'a', 100, 'paid'), paid_total: 60 }, run('1', 'b', -30, 'paid')], projects);
  assert.deepEqual([n.status, n.total, n.paid_total], ['partial', 70, 30]);
  const [m] = buildNotices([run('1', 'a', 100, 'not_paid'), run('1', 'b', -30, 'pending')], projects);
  assert.equal(m.status, 'mixed');
});
