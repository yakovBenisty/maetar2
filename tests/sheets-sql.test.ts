import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheetSql, toCell } from '../lib/sheets-sql.ts';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

test('the query as written in the sheets, including its missing closing quote', () => {
  const q = parseSheetSql("SELECT חודש_חישוב, חודש_תחולה, הפרש_מחושב, קוד_נושא FROM MUCARIM WHERE קוד_נושא IN(631,632) AND חודש_תחולה >= '2025-08-30' AND חודש_תחולה <= '2026-06-01 AND הפרש_מחושב != 0");
  assert.equal(q.collection, 'MUCARIM');
  assert.deepEqual(q.filter, { $and: [
    { קוד_נושא: { $in: [631, '631', 632, '632'] } },
    { חודש_תחולה: { $gte: d('2025-08-30') } },
    { חודש_תחולה: { $lte: d('2026-06-01') } },
    { הפרש_מחושב: { $nin: [0, '0'] } },
  ] });
});

test('columns come back in the order the sheet formulas rely on', () => {
  const w = "WHERE קוד_נושא IN(643)";
  assert.deepEqual(parseSheetSql(`SELECT חודש_חישוב, חודש_תחולה, הפרש_לתשלום, קוד_נושא, הערות FROM CHESHBONIT ${w}`).columns,
    ['הערות', 'הפרש_לתשלום', 'חודש_חישוב', 'חודש_תחולה', 'קוד_נושא']);
  assert.deepEqual(parseSheetSql(`SELECT חודש_חישוב, חודש_תחולה, סכום_מחושב, קוד_נושא, סוג_תשלום, סיבת_תשלום, תאריך_העברת_חשבון FROM YADANIIM ${w}`).columns,
    ['חודש_חישוב', 'חודש_תחולה', 'סוג_תשלום', 'סיבת_תשלום', 'סכום_מחושב', 'קוד_נושא', 'תאריך_העברת_חשבון']);
  assert.deepEqual(parseSheetSql(`SELECT חודש_חישוב, חודש_תחולה, הפרש_מחושב, קוד_נושא, סמל_מוסד, סטטוס FROM MUCARIM ${w}`).columns,
    ['הפרש_מחושב', 'חודש_חישוב', 'חודש_תחולה', 'סטטוס', 'סמל_מוסד', 'קוד_נושא']);
});

for (const [name, sql] of Object.entries({
  'other collections': 'SELECT email FROM USERS WHERE קוד_נושא IN(1)',
  'no topic filter': "SELECT קוד_נושא FROM MUCARIM WHERE חודש_תחולה >= '2025-01-01'",
  'negated topic filter': 'SELECT קוד_נושא FROM MUCARIM WHERE קוד_נושא != 1',
  'no WHERE': 'SELECT קוד_נושא FROM MUCARIM',
  'operators as field names': 'SELECT $where FROM MUCARIM WHERE קוד_נושא IN(1)',
  'operators as values': 'SELECT קוד_נושא FROM MUCARIM WHERE קוד_נושא IN(1) AND סטטוס = {$ne:1}',
  'OR': 'SELECT קוד_נושא FROM MUCARIM WHERE קוד_נושא IN(1) OR סטטוס = (1)',
  'write statements': 'DELETE FROM MUCARIM WHERE קוד_נושא IN(1)',
  'impossible date': "SELECT קוד_נושא FROM MUCARIM WHERE קוד_נושא IN(1) AND חודש_תחולה >= '2025-02-31'",
  'empty IN': 'SELECT קוד_נושא FROM MUCARIM WHERE קוד_נושא IN()',
})) test(`rejected: ${name}`, () => { assert.throws(() => parseSheetSql(sql)); });

test('cells', () => {
  assert.equal(toCell(d('2025-12-01')), '2025-12-01');
  assert.equal(toCell(null), '');
  assert.equal(toCell(0), 0);
});
