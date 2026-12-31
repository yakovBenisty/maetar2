import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryMismatch, parseAmount, parseDate, parseMonth, parsePasted, planUpload, toTable, type KeyFields } from '../lib/expense-parse.ts';

test('amounts', () => {
  const cases: [unknown, number | null][] = [['1,234.50', 1234.5], ['₪ 1,234', 1234], ['(500)', -500], ['500-', -500], ['-7', -7], ['−7', -7], [0, 0], ['', null], ['abc', null], ['1-2', null], [NaN, null]];
  for (const [input, expected] of cases) assert.equal(parseAmount(input), expected, String(input));
});

test('dates and months', () => {
  assert.equal(parseDate(45778), '2025-05-01');
  assert.equal(parseDate('01/05/2025'), '2025-05-01');
  assert.equal(parseDate('1.5.25'), '2025-05-01');
  assert.equal(parseDate('31/02/2025'), null);
  assert.equal(parseDate('ספק'), null);
  assert.equal(parseMonth('3/2026'), '2026-03');
  assert.equal(parseMonth(45778), '2025-05');
  assert.equal(parseMonth('מרץ'), 'מרץ');
});

test('tables: title rows, repeated and missing headers, blank rows', () => {
  const t = toTable([['דוח'], ['מחלקה', 'מחלקה', '', 'סכום', ''], ['a', 'b', 'c', 5, ''], ['', '', '', '', '']]);
  assert.deepEqual(t.headers, ['מחלקה', 'מחלקה (2)', 'עמודה 3', 'סכום']);
  assert.deepEqual(t.rows, [{ מחלקה: 'a', 'מחלקה (2)': 'b', 'עמודה 3': 'c', סכום: 5 }]);
});

test('pasted text with quoted cells', () => {
  assert.deepEqual(parsePasted('פרוט\tסכום\r\n"שורה\nשנייה"\t"1,000"\r\nמע"מ\t5').rows, [
    { פרוט: 'שורה\nשנייה', סכום: '1,000' }, { פרוט: 'מע"מ', סכום: '5' },
  ]);
});

const salary = (amount: number | null): KeyFields => ({ nature: 'salary', tz: '1', salary_month: '2026-01', amount });
const invoice = (tax_id: string, date: string | null = '2026-01-05'): KeyFields => ({ nature: 'invoice', invoice_number: '10', date, tax_id, amount: 5 });
const statuses = (rows: KeyFields[], existing: { key: string; tax_id?: string }[] = [], replace = false) => planUpload(rows, existing, replace).map((r) => r.status);

test('every component of one payslip is loaded, and a second upload is recognised', () => {
  const first = planUpload([salary(100), salary(20)], [], false);
  assert.deepEqual(first.map((r) => r.status), ['imported', 'imported']);
  assert.deepEqual(statuses([salary(100)], first), ['skipped']);
  assert.deepEqual(statuses([salary(100)], first, true), ['replaced']);
});

test('an invoice is identified by its number and date', () => {
  const existing = [{ key: 'invoice|10|2026-01-05', tax_id: '55' }];
  assert.deepEqual(statuses([invoice('55'), invoice(''), invoice('55', '2026-01-06')], existing), ['skipped', 'skipped', 'imported']);
});

test('the same number and date at another supplier is loaded with a warning', () => {
  const [r] = planUpload([invoice('66')], [{ key: 'invoice|10|2026-01-05', tax_id: '55' }], false);
  assert.equal(r.status, 'imported');
  assert.match(r.warning ?? '', /כמה ספקים/);
  assert.equal(planUpload([invoice('55'), invoice('66')], [], false).filter((x) => x.warning).length, 2);
});

test('rows that cannot be identified are reported, not loaded as zero', () => {
  assert.deepEqual(statuses([salary(null), invoice('55', null), { nature: 'other', amount: 5 }, { nature: 'other', amount: 5, description: 'אבטחה' }]),
    ['invalid', 'invalid', 'invalid', 'imported']);
});

test('two identical lines in one file are flagged, different lines of one invoice are not', () => {
  const plan = planUpload([invoice('55'), { ...invoice('55'), amount: 6 }, invoice('55')], [], false);
  assert.deepEqual(plan.map((r) => r.status), ['imported', 'imported', 'imported']);
  assert.deepEqual(plan.map((r) => !!r.warning), [false, false, true]);
});

test('category that contradicts the report area', () => {
  assert.ok(categoryMismatch('invoice', ' שכר '));
  assert.ok(categoryMismatch('salary', 'רכש'));
  for (const [n, c] of [['invoice', 'שכר חוגים'], ['invoice', 'רכש'], ['salary', 'שכר'], ['other', 'שכר'], ['salary', 'השתלמויות']] as const) assert.equal(categoryMismatch(n, c), null);
});
