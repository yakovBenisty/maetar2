import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectColumns, detectNature, headerSignature } from '../lib/expense-columns.ts';
import { toTable } from '../lib/expense-parse.ts';

// Header rows of the supplier tabs in use today; the values are invented.
const salary = toTable([
  ['שם פרטי', 'תאריך', 'חודש', 'מספר זהות', 'מחלקה', 'מחלקה', 'סעיף', 'תאור סעיף', 'סה"כ ברוטו', 'ב.לאומי מעביד', 'עלות עובד', 'שעות עבודה'],
  ['א', 46023, 1, 123456782, 5, 'צהרון', 10, 'שכר יסוד', 900, 50, 1000, 20],
]);
const salaryNoMonth = toTable([
  ['מספר עובד', 'שם משפחה', 'מספר זהות', 'תאור סעיף', 'סה"כ ברוטו', 'עלות עובד'], [7, 'ב', 123456782, 'נסיעות', 90, 100],
]);
const purchases = toTable([
  ["מס' מסמך", 'ספק', 'שם ספק', 'תאריך', 'פרטים', 'נגדי', 'לפני מע"מ', 'כולל מע"מ', 'בנק', 'סטטוס'],
  [101, 55, 'ספק א', '01/12/2025', 'ציוד', 4, 100, 118, '', 'שולם'],
]);
const ledger = toTable([
  ['סעיף תקציב', 'מספר', 'שם', "מס' חשבונית", 'מספר המחאה', 'תאריך', 'פרטים/הערות', 'ביצוע תקופה נוכחית לסעיף', 'סכום', 'שם חשבון נגדי', "מס' הזמנה"],
  [18, 55, 'ספק א', 101, '', 45992, 'ציוד', 100, 118, 'בנק', 9],
]);
const reservations = toTable([
  ["מס' הזמנה", 'ספק', 'שם ספק', 'תאריך', 'נגדי', 'סכום', 'פתוח', 'סטטוס'], [9, 55, 'ספק א', '01/12/2025', 4, 500, 200, 'פתוח'],
]);

test('supplier salary file', () => {
  assert.equal(detectNature(salary), 'salary');
  assert.deepEqual(detectColumns(salary, 'salary').columns, { tz: 'מספר זהות', salary_month: 'חודש', amount: 'עלות עובד', description: 'תאור סעיף' });
});

test('salary file without a month asks only for the month', () => {
  assert.equal(detectNature(salaryNoMonth), 'salary');
  assert.deepEqual(detectColumns(salaryNoMonth, 'salary').missing, ['salary_month']);
});

test('purchase file uses the amount including VAT, as the sheet does', () => {
  assert.equal(detectNature(purchases), 'invoice');
  assert.deepEqual(detectColumns(purchases, 'invoice').columns, { invoice_number: "מס' מסמך", date: 'תאריך', amount: 'כולל מע"מ', tax_id: 'ספק', description: 'פרטים' });
});

test('ledger export: the invoice number wins over the order number', () => {
  assert.deepEqual(detectColumns(ledger, 'invoice').columns, { invoice_number: "מס' חשבונית", date: 'תאריך', amount: 'סכום', tax_id: 'מספר', description: 'פרטים/הערות' });
});

test('reservations use the order number and the open amount', () => {
  const { columns } = detectColumns(reservations, 'invoice', true);
  assert.equal(columns.invoice_number, "מס' הזמנה");
  assert.equal(columns.amount, 'פתוח');
});

test('a column whose content does not fit its name is not proposed', () => {
  const t = toTable([['מספר חשבונית', 'תאריך', 'סכום', 'סכום לתשלום'], [1, 'לא ידוע', 'א', 50], [2, 'לא ידוע', 'ב', 60]]);
  const { columns, missing } = detectColumns(t, 'invoice');
  assert.equal(columns.amount, 'סכום לתשלום');
  assert.deepEqual(missing, ['date']);
  assert.equal(detectNature(t), null);
});

test('partial name matches are marked for review', () => {
  const t = toTable([['מספר חשבונית', 'תאריך', 'סכום בשקלים'], [1, '01/12/2025', 50]]);
  assert.deepEqual(detectColumns(t, 'invoice').uncertain, ['amount']);
});

test('the same headers in another order are the same file layout', () => {
  assert.equal(headerSignature(['א', "מס' ב"]), headerSignature(['מס ב', 'א ']));
});
