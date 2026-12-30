/**
 * Master sheet: refreshes the Ministry income tables in every project spreadsheet from one place.
 * Installed only in "סיכום העברות לנתיבים". Setup and usage: google-sheets/README.md
 */

const SERVER_URL = 'https://maetar2-production.up.railway.app';
const TOKEN_PROPERTY = 'SHEETS_API_TOKEN';

const MASTER_SHEET = 'עדכני';
const NAMES_ROW = 5;
const LINKS_ROW = 18;
const ENABLED_ROW = 19;
const FIRST_COL = 2;

const INCOME_SHEET = 'הכנסות משרד החינוך';
const STATUS_SHEET = 'סטטוס עדכון';
const NO_DATA_TEXT = 'אין נתונים להצגה';

// Query cell -> top-left cell of its result table. Project formulas depend on these positions.
const TARGETS = [
  { query: 'A1', cell: 'B4' },
  { query: 'A2', cell: 'J4' },
  { query: 'A3', cell: 'P4' },
  { query: 'A4', cell: 'X4' },
];
const AMOUNT_COLUMNS = ['הפרש_מחושב', 'הפרש_לתשלום', 'סכום_מחושב'];
const MAX_RUNTIME_MS = 4.5 * 60 * 1000; // Apps Script stops a run after 6 minutes

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('עדכון פרויקטים')
    .addItem('1. הגדרת מפתח גישה', 'setAccessToken')
    .addItem('2. הכנת שורת "לעדכן?"', 'prepareEnabledRow')
    .addItem('3. בדיקה בלבד (לא משנה נתונים)', 'checkAllProjects')
    .addItem('4. עדכן את כל הפרויקטים', 'updateAllProjects')
    .addToUi();
}

function setAccessToken() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt('מפתח גישה', 'הדבק את הערך של SHEETS_API_TOKEN מ-Railway:', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const token = answer.getResponseText().trim();
  if (!token) return;
  PropertiesService.getScriptProperties().setProperty(TOKEN_PROPERTY, token);
  ui.alert('המפתח נשמר.');
}

/** Adds the yes/no row under the links. New projects start as "לא", so nothing is updated by accident. */
function prepareEnabledRow() {
  const sheet = getMasterSheet_();
  sheet.getRange(ENABLED_ROW, 1).setValue('לעדכן? (כן/לא)');
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(['כן', 'לא'], true).build();
  readProjects_().forEach(function (project) {
    const cell = sheet.getRange(ENABLED_ROW, project.col);
    if (!String(cell.getValue()).trim()) cell.setValue('לא');
    cell.setDataValidation(rule);
  });
}

function checkAllProjects() { run_(true); }

function updateAllProjects() {
  const ui = SpreadsheetApp.getUi();
  const names = readProjects_().filter(function (p) { return p.enabled; }).map(function (p) { return p.name; });
  if (names.length === 0) {
    ui.alert('אין פרויקט שמסומן "כן" בשורה ' + ENABLED_ROW + '.');
    return;
  }
  const answer = ui.alert('לעדכן ' + names.length + ' פרויקטים?', names.join('\n'), ui.ButtonSet.YES_NO);
  if (answer === ui.Button.YES) run_(false);
}

function run_(checkOnly) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) throw new Error('עדכון אחר כבר רץ. נסה שוב בעוד כמה דקות.');
  try {
    const started = Date.now();
    const status = [];
    readProjects_().forEach(function (project) {
      if (!checkOnly && !project.enabled) {
        status.push(statusRow_(project, '', null, 'דולג: לא מסומן "כן"'));
      } else if (Date.now() - started > MAX_RUNTIME_MS) {
        status.push(statusRow_(project, '', null, 'לא הספיק לרוץ. הרץ שוב.'));
      } else {
        try {
          processProject_(project, checkOnly).forEach(function (table) {
            status.push(statusRow_(project, table.name, table, checkOnly ? 'נבדק, לא שונה' : 'עודכן'));
          });
        } catch (error) {
          // One broken project must not stop the others.
          status.push(statusRow_(project, '', null, 'שגיאה: ' + error.message));
        }
      }
    });
    writeStatus_(status, checkOnly);
  } finally {
    lock.releaseLock();
  }
}

function processProject_(project, checkOnly) {
  const sheet = SpreadsheetApp.openById(project.id).getSheetByName(INCOME_SHEET);
  if (!sheet) throw new Error('לא נמצאה הלשונית "' + INCOME_SHEET + '"');

  const targets = TARGETS.map(function (t) {
    return { cell: t.cell, query: t.query, sql: String(sheet.getRange(t.query).getValue()).trim() };
  }).filter(function (t) { return /^SELECT\s/i.test(t.sql); });
  if (targets.length === 0) throw new Error('לא נמצאו שאילתות ב-A1:A4');

  // Everything is fetched and validated before the first write, so an error leaves the project untouched.
  const results = fetchResults_(targets.map(function (t) { return t.sql; }));
  const tables = targets.map(function (t, i) { return compareTable_(sheet, t, results[i]); });
  if (!checkOnly) {
    tables.forEach(function (table) { writeTable_(sheet, table); });
    SpreadsheetApp.flush();
  }
  return tables;
}

function fetchResults_(queries) {
  const token = PropertiesService.getScriptProperties().getProperty(TOKEN_PROPERTY);
  if (!token) throw new Error('לא הוגדר מפתח גישה');
  const response = UrlFetchApp.fetch(SERVER_URL + '/api/sheets/query', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ queries: queries }),
    muteHttpExceptions: true,
    followRedirects: false,
  });
  const code = response.getResponseCode();
  let body = null;
  try { body = JSON.parse(response.getContentText()); } catch (e) { /* not JSON: reported below */ }
  if (code === 401) throw new Error('מפתח הגישה שגוי או לא מוגדר בשרת');
  if (code !== 200 || !body || !body.ok) throw new Error('שרת ' + code + (body && body.error ? ': ' + body.error : ''));
  if (!Array.isArray(body.results) || body.results.length !== queries.length) throw new Error('תשובה חלקית מהשרת');
  return body.results;
}

/** Old versus new row count and total. Refuses when the headers in the sheet are not the expected ones. */
function compareTable_(sheet, target, result) {
  const top = sheet.getRange(target.cell);
  const row = top.getRow();
  const col = top.getColumn();
  const columns = result.columns;
  const oldRowCount = Math.max(sheet.getLastRow() - row, 0);
  const existing = sheet.getRange(row, col, oldRowCount + 1, columns.length).getValues();

  existing[0].forEach(function (header, i) {
    const text = String(header).trim();
    if (text && text !== columns[i] && text !== NO_DATA_TEXT && text.indexOf('שגיאה') !== 0) {
      throw new Error('מבנה הטבלה ב-' + target.cell + ' שונה: נמצא "' + text + '" במקום "' + columns[i] + '"');
    }
  });

  const amountIndex = columns.findIndex(function (c) { return AMOUNT_COLUMNS.indexOf(c) >= 0; });
  const sum = function (rows) {
    return rows.reduce(function (total, r) { return total + (Number(r[amountIndex]) || 0); }, 0);
  };
  const oldRows = existing.slice(1).filter(function (r) {
    return r.some(function (v) { return v !== '' && v !== null; });
  });
  return {
    name: target.query + ' → ' + target.cell,
    row: row, col: col, columns: columns, rows: result.rows, oldRowCount: oldRowCount,
    oldCount: oldRows.length, newCount: result.rows.length,
    oldSum: sum(oldRows), newSum: sum(result.rows),
  };
}

/** Writes the new table, then clears what is left of a longer previous one, in this table's columns only. */
function writeTable_(sheet, table) {
  const width = table.columns.length;
  const values = [table.columns].concat(table.rows.map(function (r) { return r.map(asText_); }));
  const missing = table.row + values.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  sheet.getRange(table.row, table.col, values.length, width).setValues(values);
  const leftover = table.oldRowCount - table.rows.length;
  if (leftover > 0) sheet.getRange(table.row + values.length, table.col, leftover, width).clearContent();
}

/** Text from the data must never be read as a formula. */
function asText_(value) {
  return typeof value === 'string' && /^[=+]/.test(value) ? "'" + value : value;
}

function readProjects_() {
  const sheet = getMasterSheet_();
  const width = sheet.getLastColumn() - FIRST_COL + 1;
  const rowValues = function (row) { return sheet.getRange(row, FIRST_COL, 1, width).getValues()[0]; };
  const names = rowValues(NAMES_ROW);
  const enabled = rowValues(ENABLED_ROW);
  const projects = [];
  rowValues(LINKS_ROW).forEach(function (link, i) {
    const match = String(link).match(/\/spreadsheets\/d\/([\w-]+)/);
    if (!match) return;
    projects.push({
      id: match[1],
      col: FIRST_COL + i,
      name: String(names[i]) || 'עמודה ' + (FIRST_COL + i),
      enabled: String(enabled[i]).trim() === 'כן',
    });
  });
  return projects;
}

function getMasterSheet_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MASTER_SHEET);
  if (!sheet) throw new Error('לא נמצאה הלשונית "' + MASTER_SHEET + '"');
  return sheet;
}

function statusRow_(project, tableName, table, result) {
  const numbers = table
    ? [table.oldCount, table.newCount, table.oldSum, table.newSum, table.newSum - table.oldSum]
    : ['', '', '', '', ''];
  return [project.name, tableName].concat(numbers, [result]);
}

function writeStatus_(rows, checkOnly) {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(STATUS_SHEET) || spreadsheet.insertSheet(STATUS_SHEET);
  const header = ['פרויקט', 'טבלה', 'שורות קודם', 'שורות חדש', 'סכום קודם', 'סכום חדש', 'הפרש', 'תוצאה'];
  sheet.clear();
  sheet.setRightToLeft(true);
  sheet.getRange(1, 1).setValue((checkOnly ? 'בדיקה בלבד' : 'עדכון') + ' | ' + new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }));
  sheet.getRange(2, 1, 1, header.length).setValues([header]).setFontWeight('bold');
  if (rows.length > 0) {
    sheet.getRange(3, 1, rows.length, header.length).setValues(rows);
    sheet.getRange(3, 5, rows.length, 3).setNumberFormat('#,##0.00');
  }
  spreadsheet.setActiveSheet(sheet);
}
