import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNotices, type NoticeRun } from '../lib/notices.ts';

const run = (notice_id: string, project_id: string, suggested_amount: number, status: NoticeRun['status'], created_at = '2027-01-01'): NoticeRun =>
  ({ _id: `${notice_id}${project_id}`, notice_id, operator_name: 'מפעיל', project_id, suggested_amount, paid_total: status === 'paid' ? suggested_amount : 0, status, created_at, created_by: 'x' });
const projects = new Map([['a', { name: 'א', budget_year: 'תשפו', tabar_section: '1' }]]);

test('one line per project with its own sign, and a net total', () => {
  const [n] = buildNotices([run('1', 'a', 1000.1, 'pending'), run('1', 'b', -300.2, 'pending')], projects);
  assert.deepEqual(n.lines.map((l) => l.amount), [1000.1, -300.2]);
  assert.equal(n.total, 699.9);
  assert.equal(n.lines[0].name, 'א');
});

test('newest first; a notice whose lines differ is mixed', () => {
  const list = buildNotices([run('1', 'a', 5, 'paid'), run('1', 'b', -5, 'pending'), run('2', 'a', 7, 'paid', '2027-02-01')], projects);
  assert.deepEqual(list.map((n) => [n._id, n.status, n.total]), [['2', 'paid', 7], ['1', 'mixed', 0]]);
});
