/**
 * קבצי רשות לבקרת גני ילדים: איתור תלמידים (מערכת הרישום של הרשות — המבנה משתנה מרשות לרשות),
 * מצבת, אמח"י ושגויים (משרד החינוך). הקובץ הזה משותף לדפדפן ולשרת: הגדרות השדות, זיהוי שורת
 * הכותרות, הצעת עמודה לכל שדה ונרמול ערכים. אין כאן גישה ל-DB.
 *
 * הקובץ נקרא בדפדפן, והמשתמש ממפה עמודות לשדות. לשרת נשלחים רק השדות הממופים — טלפונים, מיילים,
 * כתובות ופרטי הורים לא עוזבים את הדפדפן.
 */

export type AuthFileType = 'itur' | 'mazevet' | 'amhi' | 'shguim'
export type FieldKind = 'id' | 'mosad' | 'date' | 'number' | 'text'

export interface FieldDef {
  key: string
  label: string
  required: boolean
  kind: FieldKind
  /** שמות עמודה מוכרים, לפי סדר עדיפות. השוואה אחרי נרמול (בלי רווחים כפולים, גרשיים וסוגריים). */
  synonyms: string[]
}

export interface FileTypeDef {
  type: AuthFileType
  label: string
  source: string
  collection: string
  /** שדה מפתח לביטול כפילויות (שורות זהות לאותו מפתח נשמרות פעם אחת) */
  dedupeKey?: string
  fields: FieldDef[]
}

const ID_SYN = ['מספר זהות', 'מס תלמיד', 'מספר תלמיד', 'תז תלמיד', 'תז', 'ת.ז', 'תעודת זהות', 'מס זהות', 'זהות']

export const FILE_TYPES: Record<AuthFileType, FileTypeDef> = {
  itur: {
    type: 'itur',
    label: 'איתור תלמידים',
    source: 'מערכת הרישום של הרשות',
    collection: 'AUTH_ITUR',
    dedupeKey: 'student_id',
    fields: [
      { key: 'student_id', label: 'מספר תלמיד (ת"ז)', required: true, kind: 'id', synonyms: ID_SYN },
      { key: 'mosad_code', label: 'סמל מוסד משובץ', required: true, kind: 'mosad', synonyms: ['מוסד משובץ', 'סמל מוסד משובץ', 'קוד מוסד משובץ', 'סמל גן', 'סמל מוסד', 'קוד מוסד'] },
      { key: 'birth_date', label: 'תאריך לידה', required: true, kind: 'date', synonyms: ['תאריך לידה', 'ת. לידה', 'לידה'] },
      { key: 'mosad_name', label: 'שם מוסד משובץ', required: false, kind: 'text', synonyms: ['שם מוסד משובץ', 'שם גן', 'שם מוסד'] },
      { key: 'first_name', label: 'שם פרטי', required: false, kind: 'text', synonyms: ['שם פרטי', 'שם פרטי תלמיד'] },
      { key: 'last_name', label: 'שם משפחה', required: false, kind: 'text', synonyms: ['שם משפחה', 'שם משפחה תלמיד'] },
    ],
  },
  mazevet: {
    type: 'mazevet',
    label: 'מצבת',
    source: 'משרד החינוך',
    collection: 'AUTH_MAZEVET',
    dedupeKey: 'student_id',
    fields: [
      { key: 'student_id', label: 'מספר זהות', required: true, kind: 'id', synonyms: ID_SYN },
      { key: 'mosad_code', label: 'סמל מוסד', required: true, kind: 'mosad', synonyms: ['סמל מוסד', 'קוד מוסד'] },
      { key: 'kita', label: 'כיתה (טרום חובה / חובה)', required: true, kind: 'text', synonyms: ['כתה', 'כיתה', 'שכבה'] },
      { key: 'mosad_name', label: 'שם מוסד', required: false, kind: 'text', synonyms: ['מוסד', 'שם מוסד'] },
      { key: 'school_year', label: 'שנת לימודים', required: false, kind: 'number', synonyms: ['שנת לימודים', 'שנה'] },
    ],
  },
  amhi: {
    type: 'amhi',
    label: 'אמח"י',
    source: 'משרד החינוך',
    collection: 'AUTH_AMHI',
    dedupeKey: 'mosad_code',
    fields: [
      { key: 'mosad_code', label: 'סמל מוסד', required: true, kind: 'mosad', synonyms: ['סמל מוסד', 'קוד מוסד'] },
      { key: 'sug_hinuch', label: 'סוג חינוך (רגיל / מיוחד)', required: true, kind: 'text', synonyms: ['תאור סוג חינוך', 'תיאור סוג חינוך', 'סוג חינוך'] },
      { key: 'assigned_34', label: 'משובצים גילאי 3-4', required: true, kind: 'number', synonyms: ['כמות משובצים גילאי 3-4 לפי כיתה', 'כמות משובצים גילאי 3-4', 'משובצים גילאי 3-4'] },
      { key: 'assigned_56', label: 'משובצים גילאי 5-6', required: true, kind: 'number', synonyms: ['כמות משובצים גילאי 5-6 ומעלה לפי כיתה', 'כמות משובצים גילאי 5-6 ומעלה', 'משובצים גילאי 5-6'] },
      { key: 'mosad_name', label: 'שם מוסד', required: false, kind: 'text', synonyms: ['שם מוסד'] },
      { key: 'mutav_code', label: 'סמל מוטב', required: false, kind: 'number', synonyms: ['סמל מוטב בגנים', 'סמל מוטב'] },
      { key: 'wrong_34', label: 'שגויי שיבוץ גילאי 3-4', required: false, kind: 'number', synonyms: ['כמות שגויי שיבוץ גילאי 3-4'] },
      { key: 'wrong_56', label: 'שגויי שיבוץ גילאי 5-6', required: false, kind: 'number', synonyms: ['כמות שגויי שיבוץ גילאי 5-6 ומעלה', 'כמות שגויי שיבוץ גילאי 5-6'] },
    ],
  },
  shguim: {
    type: 'shguim',
    label: 'שגויים',
    source: 'משרד החינוך',
    collection: 'AUTH_SHGUIM',
    fields: [
      { key: 'student_id', label: 'מספר זהות', required: true, kind: 'id', synonyms: ID_SYN },
      { key: 'mosad_code', label: 'סמל מוסד', required: true, kind: 'mosad', synonyms: ['סמל מוסד', 'קוד מוסד'] },
      { key: 'error_code', label: 'קוד שגיאה', required: true, kind: 'text', synonyms: ['קוד שגיאה 1', 'קוד שגיאה'] },
      { key: 'error_desc', label: 'תיאור שגיאה', required: false, kind: 'text', synonyms: ['תיאור שגיאה 1', 'תאור שגיאה 1', 'תיאור שגיאה', 'תאור שגיאה'] },
      { key: 'mosad_name', label: 'שם מוסד', required: false, kind: 'text', synonyms: ['שם מוסד'] },
      { key: 'first_name', label: 'שם פרטי', required: false, kind: 'text', synonyms: ['שם פרטי'] },
      { key: 'last_name', label: 'שם משפחה', required: false, kind: 'text', synonyms: ['שם משפחה'] },
    ],
  },
}

export const FILE_TYPE_ORDER: AuthFileType[] = ['itur', 'mazevet', 'amhi', 'shguim']

export interface RowFilter { column: string; values: string[] }

export interface SavedMapping {
  type: AuthFileType
  mapping: Record<string, string>   // field key → כותרת העמודה בקובץ
  filters: RowFilter[]
  updated_at?: string
}

// ─── נרמול ─────────────────────────────────────────────────────────────────────

export function normHeader(h: unknown): string {
  return String(h ?? '')
    .replace(/[‎‏﻿]/g, '')
    .replace(/["'״׳()]/g, '')
    .replace(/[_\-.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function cellText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10)
  return String(v).trim()
}

/** ת"ז / סמל מוסד: ספרות בלבד, בלי אפסים מובילים — כך 012345678 ו-12345678 נחשבים אותו מספר. */
export function normCode(v: unknown): string {
  const digits = cellText(v).replace(/\.0+$/, '').replace(/\D/g, '')
  return digits.replace(/^0+(?=\d)/, '')
}

export function toNumber(v: unknown): number {
  if (typeof v === 'number') return isFinite(v) ? v : 0
  const n = Number(cellText(v).replace(/[,\s₪]/g, ''))
  return isFinite(n) ? n : 0
}

// ─── תאריכים ───────────────────────────────────────────────────────────────────

const DMY = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})/

/**
 * סדר יום/חודש בעמודה: בקבצים שונים מגיע גם 24/06/21 (יום/חודש) וגם 4/25/2020 (חודש/יום).
 * אם באחד הערכים החלק הראשון גדול מ-12 — יום/חודש; אם השני גדול מ-12 — חודש/יום; אחרת יום/חודש.
 */
export function detectDateOrder(values: unknown[]): 'dmy' | 'mdy' {
  let dmy = 0, mdy = 0
  for (const v of values) {
    const m = cellText(v).match(DMY)
    if (!m) continue
    if (+m[1] > 12) dmy++
    else if (+m[2] > 12) mdy++
  }
  return mdy > dmy ? 'mdy' : 'dmy'
}

/** תאריך → 'YYYY-MM-DD' או '' אם לא ניתן לפענח. */
export function parseDate(v: unknown, order: 'dmy' | 'mdy'): string {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : fmtYMD(v.getFullYear(), v.getMonth() + 1, v.getDate())
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // מספר סידורי של Excel
    const d = new Date(Math.round((v - 25569) * 86400000))
    return fmtYMD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  const s = cellText(v)
  const iso = s.match(ISO)
  if (iso) return fmtYMD(+iso[1], +iso[2], +iso[3])
  const m = s.match(DMY)
  if (!m) return ''
  let [, a, b, y] = m
  const year = y.length === 2 ? 2000 + +y : +y
  if (order === 'mdy') [a, b] = [b, a]
  return fmtYMD(year, +b, +a)
}

function fmtYMD(y: number, m: number, d: number): string {
  if (!(y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return ''
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// ─── שורת כותרות והצעת מיפוי ────────────────────────────────────────────────────

function headerScore(h: string, f: FieldDef): number {
  const n = normHeader(h)
  if (!n) return 0
  const syn = f.synonyms.map(normHeader)
  const exact = syn.indexOf(n)
  if (exact >= 0) return 100 - exact
  // התאמה חלקית רק כשהמילה המוכרת מופיעה בשלמותה, וככל שהכותרת קצרה יותר — טוב יותר
  // (כך "מוסד משובץ" לא נבחר בטעות ל"שם מוסד משובץ" כשיש גם עמודה מדויקת).
  let best = 0
  for (let i = 0; i < syn.length; i++) {
    if (syn[i] && n.includes(syn[i])) best = Math.max(best, 50 - i - (n.length - syn[i].length) / 10)
  }
  return best
}

/** בוחר את שורת הכותרות מבין 15 השורות הראשונות: השורה שמתאימה לכי הרבה שדות. */
export function detectHeaderRow(rows: unknown[][], type: AuthFileType): number {
  const fields = FILE_TYPES[type].fields
  let bestRow = 0, bestScore = -1
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const headers = rows[r] ?? []
    let score = 0
    for (const f of fields) if (headers.some(h => headerScore(cellText(h), f) > 0)) score += f.required ? 2 : 1
    if (score > bestScore) { bestScore = score; bestRow = r }
  }
  return bestRow
}

function kindRatio(values: unknown[], kind: FieldKind): number {
  const sample = values.map(cellText).filter(Boolean).slice(0, 200)
  if (sample.length === 0) return 0
  const ok = sample.filter(s => {
    const d = s.replace(/\.0+$/, '')
    if (kind === 'id') return /^\d{5,9}$/.test(d)
    if (kind === 'mosad') return /^\d{5,7}$/.test(d)
    if (kind === 'date') return DMY.test(s) || ISO.test(s)
    if (kind === 'number') return /^-?[\d,.]+$/.test(d)
    return true
  }).length
  return ok / sample.length
}

/**
 * הצעת עמודה לכל שדה: קודם לפי שם העמודה (שמות מוכרים), ולשדות חובה שלא נמצאו — לפי התוכן
 * (ת"ז = 5–9 ספרות, סמל מוסד = 5–7 ספרות, תאריך). עמודה לא מוצעת לשני שדות.
 */
export function suggestMapping(headers: string[], columns: unknown[][], type: AuthFileType): Record<string, string> {
  const fields = FILE_TYPES[type].fields
  const used = new Set<number>()
  const result: Record<string, string> = {}

  const candidates: { f: FieldDef; col: number; score: number }[] = []
  for (const f of fields) headers.forEach((h, col) => {
    const s = headerScore(h, f)
    if (s > 0) candidates.push({ f, col, score: s })
  })
  candidates.sort((a, b) => b.score - a.score)
  for (const c of candidates) {
    if (result[c.f.key] !== undefined || used.has(c.col)) continue
    result[c.f.key] = headers[c.col]
    used.add(c.col)
  }

  for (const f of fields) {
    if (result[f.key] !== undefined || !f.required || f.kind === 'text') continue
    let best = -1, bestRatio = 0.8
    headers.forEach((_, col) => {
      if (used.has(col)) return
      const r = kindRatio(columns[col] ?? [], f.kind)
      if (r > bestRatio) { bestRatio = r; best = col }
    })
    if (best >= 0) { result[f.key] = headers[best]; used.add(best) }
  }
  return result
}

// ─── קבוצות גיל ───────────────────────────────────────────────────────────────

/** שנת הלימודים של חודש 'YYYY-MM': ספטמבר–דצמבר שייכים לשנה שמתחילה באותה שנה. */
export function schoolYearStart(period: string): number {
  const [y, m] = period.split('-').map(Number)
  return m >= 9 ? y : y - 1
}

export type AgeGroup = 'גיל 3' | 'גיל 4' | 'חובה' | 'אחר'

/** קבוצת גיל לפי שנת לידה: בשנת לימודים שמתחילה ב-Y, חובה = ילידי Y-5, גיל 4 = Y-4, גיל 3 = Y-3. */
export function ageGroup(birthDate: string, syStart: number): AgeGroup {
  const y = Number(birthDate.slice(0, 4))
  if (!y) return 'אחר'
  if (y === syStart - 5) return 'חובה'
  if (y === syStart - 4) return 'גיל 4'
  if (y === syStart - 3) return 'גיל 3'
  return 'אחר'
}

export function isSpecialEd(sug: string): boolean {
  return sug.includes('מיוחד')
}

/** במצבת: "טרום חובה" = גילאי 3–4, "חובה" = גיל 5. */
export function mazevetLevel(kita: string): 'טרום' | 'חובה' | 'אחר' {
  if (kita.includes('טרום')) return 'טרום'
  if (kita.includes('חובה')) return 'חובה'
  return 'אחר'
}
