import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeAmount, isValidPayment } from '../lib/charges.ts';

test('a charge is issued for any balance, negative included, but not for a balanced project', () => {
  assert.equal(chargeAmount(100.004), 100);
  assert.equal(chargeAmount(-500.129), -500.13);
  assert.equal(chargeAmount(0.004), null);
  assert.equal(chargeAmount(-0.004), null);
});

test('a charge is closed with an amount of its own sign', () => {
  assert.ok(isValidPayment(100, 60) && isValidPayment(-100, -60));
  for (const [suggested, amount] of [[100, -60], [-100, 60], [100, 0], [-100, 0], [-100, NaN]]) assert.ok(!isValidPayment(suggested, amount));
});
