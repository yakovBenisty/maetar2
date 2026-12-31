import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { NAV, activeHref, navFor, type NavEntry } from '../lib/nav-items.ts';

const hrefs = (entries: NavEntry[]) => entries.flatMap((e) => ('group' in e ? e.items.map((i) => i.href) : [e.href]));
const COMMON = ['/', '/upload', '/mitar-sync', '/prepare', '/runs', '/rikhuz', '/reports', '/reports/income', '/mapping', '/audit', '/kindergarten-control', '/authority-files', '/noseme', '/mosdot'];
const SETTLEMENT = ['/projects', '/settlement/dashboard', '/settlement/operator-report', '/settlement/notices', '/operators']; // the last two were added after the regrouping

test('every screen appears in the menu exactly once', () => {
  const pages = (readdirSync(new URL('../app', import.meta.url), { recursive: true }) as string[])
    .filter((f) => /(^|\/)page\.tsx$/.test(f) && !f.includes('[') && !f.startsWith('login'))
    .map((f) => `/${f.replace(/\/?page\.tsx$/, '')}`);
  assert.deepEqual(hrefs(NAV).sort(), pages.sort());
});

test('each role sees the same screens as before the menu was regrouped', () => {
  const seen = (role?: string) => hrefs(navFor(role)).sort();
  assert.deepEqual(seen('user'), [...COMMON].sort());
  assert.deepEqual(seen(undefined), [...COMMON].sort());
  assert.deepEqual(seen('program_manager'), [...COMMON, ...SETTLEMENT].sort());
  for (const role of ['admin', 'super_admin']) assert.deepEqual(seen(role), [...COMMON, ...SETTLEMENT, '/users'].sort());
  assert.deepEqual(seen('operator'), ['/projects', '/settlement/operator-report']);
});

test('no empty groups, and suppliers get a flat list', () => {
  for (const role of ['user', 'admin']) assert.ok(navFor(role).every((e) => !('group' in e) || e.items.length > 0));
  assert.ok(!navFor('user').some((e) => 'group' in e && e.group === 'התחשבנות פרויקטים'));
  assert.ok(navFor('operator').every((e) => !('group' in e)));
});

test('active item', () => {
  for (const [path, expected] of [['/', '/'], ['/projects/123', '/projects'], ['/reports/income', '/reports/income'], ['/reports', '/reports'], ['/projectsx', undefined]] as const) {
    assert.equal(activeHref(path), expected);
  }
});
