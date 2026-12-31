import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceDate, advanceYear } from '../lib/next-year.ts';

test('the year in a name or budget year moves by one, in the same spelling', () => {
  for (const [from, to] of [
    ['ניצנים תשפו', 'ניצנים תשפז'], ['ניצנים תשפ"ז', 'ניצנים תשפ"ח'], ['בי"ס של החופש תשפ״ה', 'בי"ס של החופש תשפ״ו'],
    ['תשפט', 'תשצ'], ['תשפ"ט', 'תש"צ'], ['תשצ"ד', 'תשצ"ה'], ['תשצ', 'תשצא'], ['2026', '2027'], ['2025-2026', '2026-2027'],
    ['קייטנות חנוכה', 'קייטנות חנוכה'], ['תשלומים', 'תשלומים'], ['פרויקט 120261', 'פרויקט 120261'],
  ]) assert.equal(advanceYear(from), to);
});

test('dates', () => {
  assert.equal(advanceDate('2026-08-30T00:00:00.000Z'), '2027-08-30');
  assert.equal(advanceDate('2028-02-29'), '2029-02-28');
  assert.equal(advanceDate(new Date('2027-02-28')), '2028-02-28');
});
