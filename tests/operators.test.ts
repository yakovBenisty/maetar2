import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessChanges, parseOperator } from '../lib/operators.ts';

test('fields are trimmed, emails deduplicated and spelled as registered', () => {
  assert.deepEqual(parseOperator({ name: '  מפעיל  א ', tax_id: 51, emails: ['A@x.co', 'a@X.co', ' ', 'b@x.co'] }, ['a@x.co']),
    { name: 'מפעיל א', tax_id: '51', contact_name: '', phone: '', emails: ['a@x.co', 'b@x.co'] });
});

test('invalid input', () => {
  assert.ok('error' in parseOperator({ name: ' ' }));
  for (const email of ['a', 'a@b', 'a@x.co, b@x.co', 'a b@x.co']) assert.ok('error' in parseOperator({ name: 'א', emails: [email] }), email);
  assert.deepEqual((parseOperator({ name: 'א', emails: 'a@x.co' }) as { emails: string[] }).emails, []);
});

test('access changes follow what the projects hold today', () => {
  const projects = [{ operator_emails: ['a', 'old'] }, { operator_emails: ['a', 'b'] }, {}];
  assert.deepEqual(accessChanges(projects, ['a', 'c']), { gained: ['a', 'c'], lost: ['old', 'b'] });
  assert.deepEqual(accessChanges([{ operator_emails: ['a'] }], ['a']), { gained: [], lost: [] });
  assert.deepEqual(accessChanges([], ['a']), { gained: [], lost: [] });
});
