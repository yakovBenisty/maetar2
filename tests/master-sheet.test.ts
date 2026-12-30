import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Minimal in-memory Google Sheets: enough to run master-sheet.gs for real.
type Cell = unknown;
function a1(ref: string): [number, number] {
  const m = ref.match(/^([A-Z]+)(\d+)$/)!;
  return [Number(m[2]), [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)];
}
class FakeSheet {
  cells = new Map<string, Cell>();
  writes = 0;
  log: string[] = [];
  maxRows: number;
  constructor(maxRows = 1000) { this.maxRows = maxRows; }
  get(r: number, c: number) { return this.cells.get(`${r},${c}`) ?? ''; }
  put(ref: string, rows: Cell[][]) { const [r, c] = a1(ref); rows.forEach((row, i) => row.forEach((v, j) => this.cells.set(`${r + i},${c + j}`, v))); }
  read(ref: string, h: number, w: number) { const [r, c] = a1(ref); return Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => this.get(r + i, c + j))); }
  last(i: 0 | 1) { return Math.max(0, ...[...this.cells].filter(([, v]) => v !== '').map(([k]) => Number(k.split(',')[i]))); }
  getLastRow() { return this.last(0); }
  getLastColumn() { return this.last(1); }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_: number, n: number) { this.maxRows += n; }
  clear() { this.cells.clear(); }
  setRightToLeft() {}
  getRange(a: string | number, b = 1, h = 1, w = 1) {
    const [r, c] = typeof a === 'string' ? a1(a) : [a, b];
    const range = {
      getRow: () => r, getColumn: () => c,
      getValue: () => this.get(r, c),
      getValues: () => { assert.ok(r + h - 1 <= this.maxRows, 'read past the end'); return Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => this.get(r + i, c + j))); },
      setValue: (v: Cell) => { this.writes++; this.cells.set(`${r},${c}`, v); return range; },
      setValues: (v: Cell[][]) => {
        assert.equal(v.length, h); v.forEach((row) => assert.equal(row.length, w));
        assert.ok(r + h - 1 <= this.maxRows, 'write past the end');
        this.writes++; this.log.push(`write ${r},${c}`); v.forEach((row, i) => row.forEach((x, j) => this.cells.set(`${r + i},${c + j}`, x))); return range;
      },
      clearContent: () => { this.writes++; this.log.push(`clear ${r},${c} ${h}x${w}`); for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) this.cells.delete(`${r + i},${c + j}`); return range; },
      setFontWeight: () => range, setNumberFormat: () => range, setDataValidation: () => range,
    };
    return range;
  }
}

const COLS = ['הפרש_מחושב', 'חודש_חישוב', 'חודש_תחולה', 'קוד_נושא'];
const INCOME = 'הכנסות משרד החינוך';

function setup(projects: { enabled: string; sheet?: FakeSheet }[], respond: (queries: string[], call: number) => { code: number; body: unknown }) {
  const master = new FakeSheet(26);
  const tabs: Record<string, FakeSheet> = { 'עדכני': master };
  const files: Record<string, FakeSheet | undefined> = {};
  master.put('J5', [['סה"כ']]);
  projects.forEach((p, i) => {
    files[`file${i}`] = p.sheet;
    const col = 2 + i;
    master.cells.set(`5,${col}`, `פרויקט ${i}`);
    master.cells.set(`18,${col}`, `https://docs.google.com/spreadsheets/d/file${i}/edit?gid=1`);
    master.cells.set(`19,${col}`, p.enabled);
  });
  let calls = 0;
  const alerts: string[] = [];
  const active = {
    getSheetByName: (n: string) => tabs[n] ?? null,
    insertSheet: (n: string) => (tabs[n] = new FakeSheet()),
    setActiveSheet() {},
  };
  const ui = { ButtonSet: { YES_NO: 1 }, Button: { YES: 'yes' }, alert: (t: string) => { alerts.push(t); return 'yes'; } };
  const ctx = vm.createContext({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => active,
      openById: (id: string) => ({ getSheetByName: (n: string) => (n === INCOME ? files[id] ?? null : null) }),
      getUi: () => ui, flush() {},
    },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'token' }) },
    UrlFetchApp: {
      fetch: (_: string, o: { payload: string }) => {
        const r = respond(JSON.parse(o.payload).queries, calls++);
        return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
      },
    },
  });
  vm.runInContext(readFileSync(new URL('../google-sheets/master-sheet.gs', import.meta.url), 'utf8'), ctx);
  const call = (fn: string) => vm.runInContext(`${fn}()`, ctx);
  const results = () => tabs['סטטוס עדכון'].read('A3', 10, 8).filter((r) => r[0] !== '');
  return { call, results, alerts };
}

function project(queries = 1, maxRows = 1000) {
  const s = new FakeSheet(maxRows);
  for (let i = 1; i <= queries; i++) s.put(`A${i}`, [[`SELECT q${i}`]]);
  s.put('B3', [['=SUM(B5:B)']]);
  s.put('B4', [COLS, [100, 'x', 'x', 643], [200, 'x', 'x', 643], [300, 'x', 'x', 643]]);
  s.put('G5', [['הערה שלי']]);
  return s;
}
const ok = (rows: Cell[][]) => (queries: string[]) => ({ code: 200, body: { ok: true, results: queries.map(() => ({ columns: COLS, rows })) } });

test('update replaces the table, removes stale rows and leaves neighbouring cells alone', () => {
  const s = project();
  const { call, results } = setup([{ enabled: 'כן', sheet: s }], ok([[50, '2026-01-01', '2025-12-01', 643]]));
  call('updateAllProjects');
  assert.deepEqual(s.read('B4', 4, 4), [COLS, [50, '2026-01-01', '2025-12-01', 643], ['', '', '', ''], ['', '', '', '']]);
  assert.deepEqual(s.log, ['clear 4,2 4x4', 'write 4,2']);
  assert.equal(s.get(3, 2), '=SUM(B5:B)');
  assert.equal(s.get(5, 7), 'הערה שלי');
  assert.deepEqual(results()[0], ['פרויקט 0', 'A1 → B4', 3, 1, 600, 50, -550, 'עודכן']);
});

test('check only reports the difference and writes nothing to the project', () => {
  const s = project();
  const { call, results } = setup([{ enabled: 'לא', sheet: s }], ok([[50, '', '', 643]]));
  call('checkAllProjects');
  assert.equal(s.writes, 0);
  assert.equal(results()[0][6], -550);
});

test('a project that is not marked "כן" is not touched', () => {
  const a = project(), b = project();
  const { call, results } = setup([{ enabled: 'כן', sheet: a }, { enabled: 'לא', sheet: b }], ok([]));
  call('updateAllProjects');
  assert.ok(a.writes > 0);
  assert.equal(b.writes, 0);
  assert.match(String(results()[1][7]), /דולג/);
});

test('an empty result clears the table but keeps the headers', () => {
  const s = project();
  setup([{ enabled: 'כן', sheet: s }], ok([])).call('updateAllProjects');
  assert.deepEqual(s.read('B4', 3, 4), [COLS, ['', '', '', ''], ['', '', '', '']]);
});

test('a server error leaves the project as it was and the next project still runs', () => {
  const a = project(), b = project();
  const { call, results } = setup(
    [{ enabled: 'כן', sheet: a }, { enabled: 'כן', sheet: b }],
    (q, n) => (n === 0 ? { code: 502, body: '<html>' } : ok([[1, '', '', 643]])(q)),
  );
  call('updateAllProjects');
  assert.equal(a.writes, 0);
  assert.equal(b.get(5, 2), 1);
  assert.match(String(results()[0][7]), /שגיאה: שרת 502/);
});

test('unexpected headers in any table stop the whole project before the first write', () => {
  const s = project(2);
  s.put('J4', [['הערות', 'הפרש_לתשלום']]);
  const { call, results } = setup([{ enabled: 'כן', sheet: s }], ok([[1, '', '', 643]]));
  call('updateAllProjects');
  assert.equal(s.writes, 0);
  assert.match(String(results()[0][7]), /מבנה הטבלה ב-J4/);
});

test('all four queries are written to their fixed cells and the sheet grows when needed', () => {
  const s = project(4, 10);
  const rows = Array.from({ length: 20 }, (_, i) => [i, '', '', 643]);
  setup([{ enabled: 'כן', sheet: s }], ok(rows)).call('updateAllProjects');
  for (const cell of ['B4', 'J4', 'P4', 'X4']) assert.deepEqual(s.read(cell, 1, 4)[0], COLS);
  assert.equal(s.get(24, 24), 19);
  assert.equal(s.maxRows, 24);
});

test('text that looks like a formula is stored as text', () => {
  const s = project();
  setup([{ enabled: 'כן', sheet: s }], ok([[1, '=IMPORTDATA("x")', '', 643]])).call('updateAllProjects');
  assert.equal(s.get(5, 3), '\'=IMPORTDATA("x")');
});
