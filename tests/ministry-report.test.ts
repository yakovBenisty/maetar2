import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMinistryReport } from '../lib/ministry-report.ts';
import { toTable } from '../lib/expense-parse.ts';

test('the ministry report layout, below its title row', () => {
  const rows = parseMinistryReport(toTable([
    ['דוח ביצוע חנוכה- רשות:'], [],
    ['שנת לימודים', 'סמל רשות', 'קוד נושא', 'תיאור נושא', 'קוד סעיף', 'תיאור סעיף', 'ערך לדוח הכספי', 'הערה (עד 150 תווים)'],
    [2026, 1, 10, 'הוצאות', 5, 'שכר סייעות', 1200, 'הערה'], [2026, 1, 10, '', 6, '', '', ''], [2026, 1, 10, 'משתתפים', 7, 'מספר ילדים', '30 ילדים', ''],
  ]));
  assert.deepEqual(rows, [
    { activity: '', topic: 'הוצאות', section: 'שכר סייעות', value: '1200', note: 'הערה' },
    { activity: '', topic: 'משתתפים', section: 'מספר ילדים', value: '30 ילדים', note: '' },
  ]);
});

test('another file is not accepted as a report', () => {
  assert.equal(parseMinistryReport(toTable([["מס' חשבונית", 'סכום'], [1, 5]])), null);
});
