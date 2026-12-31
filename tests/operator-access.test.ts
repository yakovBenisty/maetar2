import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operatorMayOpen } from '../lib/operator-access.ts';
import { chargeAmount, chargeStatus } from '../lib/charges.ts';

test('a supplier can open only projects, expenses and settlement', () => {
  for (const p of ['/projects', '/projects/abc', '/settlement/operator-report', '/api/expenses', '/api/expenses/mappings', '/api/projects/1/income', '/api/settlement/preview', '/api/auth/session']) {
    assert.equal(operatorMayOpen(p), true, p);
  }
  for (const p of ['/', '/upload', '/users', '/settlement/dashboard', '/api/import', '/api/process', '/api/reports/query', '/api/authority-files', '/api/users', '/api/debug', '/api/projectsx', '/projects-old', '/api/some-new-route']) {
    assert.equal(operatorMayOpen(p), false, p);
  }
});

test('charges: nothing to pay creates no charge, and records from before charges count as paid', () => {
  assert.equal(chargeAmount(100.006), 100.01);
  for (const none of [0, -5, 0.004]) assert.equal(chargeAmount(none), null);
  assert.equal(chargeStatus({}), 'paid');
});
