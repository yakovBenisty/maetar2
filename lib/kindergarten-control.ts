import type { Db } from 'mongodb'
import { yyyymmExprFromField, monthToYYYYMM } from '@/lib/report-date-utils'
import {
  FILE_TYPES, ageGroup, isSpecialEd, mazevetLevel, schoolYearStart, matchesAuthority, DEFAULT_AUTHORITY,
  type AgeGroup,
} from '@/lib/authority-files'

/**
 * בקרת גני ילדים לחודש — אותו חישוב כמו בגיליון "ניתוח מיתר תכנון":
 *  - בדיקה לכל תלמיד באיתור: קיים במצבת? באותו גן? מופיע בשגויים?
 *  - טבלה לכל גן: איתור / מצבת / אמח"י, זכאות לילדי סטייה ולסייעת שנייה.
 *  - פרמטרי הדוח: 1.1 ילדים ברשות מול מתוקצבים, 1.3 סייעת שנייה, 1.4 ילדי סטייה.
 * המתוקצבים נלקחים מקבצי המיתר של אותו חודש חישוב ואותו חודש תחולה (GY003, GY019, MUCARIM 614).
 */

export const SETTINGS_ID = 'kindergarten'

export interface KgSettings {
  /** תקן ילדים בגן מיוחד: זכאות לילדי סטייה = התקן פחות מספר הילדים בגן */
  deviation_class_size: number
  /** סף משובצים בגילאי 3-4 (אמח"י) לזכאות לסייעת שנייה */
  aide_threshold: number
  /** קוד הנושא של סייעת שנייה בקובץ המוכרים */
  aide_topic: number
  /** מוטב הרשות: רק גני המוטב (לפי אמח"י) ותלמידיהם נכנסים לחישוב */
  authority_code: string
  authority_name: string
}

export const DEFAULT_SETTINGS: KgSettings = {
  deviation_class_size: 31, aide_threshold: 30, aide_topic: 614,
  authority_code: DEFAULT_AUTHORITY.code, authority_name: DEFAULT_AUTHORITY.name,
}

export interface StudentCheck {
  student_id: string
  first_name: string
  last_name: string
  mosad_code: string
  mosad_name: string
  birth_date: string
  age_group: AgeGroup
  sug_hinuch: string
  mazevet_mosad: string | null
  status: 'תקין' | 'לא במצבת' | 'במצבת בגן אחר'
  errors: string[]
}

export interface KgRow {
  mosad_code: string
  mosad_name: string
  sug_hinuch: string
  itur_total: number
  itur_age3: number
  itur_age4: number
  itur_hova: number
  itur_other: number
  mazevet_total: number
  mazevet_trom: number
  mazevet_hova: number
  amhi_34: number | null
  amhi_56: number | null
  amhi_wrong: number | null
  deviation_entitlement: number
  aide_eligible: boolean
  mazevet_trom_over: boolean
  wrong_students: number
  not_in_mazevet: number
  other_kg_in_mazevet: number
  in_itur: boolean
  in_amhi: boolean
}

export interface ExcludedKg {
  mosad_code: string
  mosad_name: string
  students: number
  owner_code: string
  owner_name: string
}

export interface KgReport {
  period: string
  school_year_start: number
  settings: KgSettings
  files: Record<string, { rows: number; filename: string; uploaded_at: string } | null>
  students: StudentCheck[]
  kindergartens: KgRow[]
  /** סינון לפי מוטב הרשות: כמה שורות נטענו וכמה נשארו בחישוב */
  scope: {
    authority_code: string
    authority_name: string
    /** האם בקובץ אמח"י יש סמל/שם מוטב — בלעדיו אי אפשר לסנן */
    amhi_has_mutav: boolean
    amhi_total: number; amhi_kept: number
    itur_total: number; itur_kept: number
    shguim_total: number; shguim_kept: number
    /** גנים של המוטב לפי אמח"י */
    authority_kindergartens: number
    /** סמלים באיתור שאינם בקובץ אמח"י כלל — הוצאו מהחישוב */
    not_in_amhi: ExcludedKg[]
    /** סמלים באיתור שבאמח"י משויכים למוטב אחר — הוצאו מהחישוב */
    other_owner: ExcludedKg[]
  }
  /** שגויים שאינם תלמידים באיתור (לא נכנסים לספירת השגויים של הרשות) */
  errors_outside_itur: number
  summary: {
    children: { authority: number; budgeted_gy003: number | null; budgeted_gy019_hova: number | null; budgeted: number | null; gap: number | null; wrong_kindergartens: number; wrong_students: number; not_in_mazevet: number; other_kg_in_mazevet: number }
    aide: { eligible: number; budgeted: number | null; gap: number | null; amhi_trom_students: number; mazevet_trom_students: number; mazevet_eligible: number }
    deviation: { entitlement: number; budgeted: number | null; gap: number | null; special_kindergartens: number }
    /** חיוב גננות (נושא 33, GY033): נדרש = מספר הגנים, בפועל = משרות מדווחות + קיזוז חרדי */
    teachers: {
      required: number | null
      required_source: 'amhi' | 'itur' | null
      actual: number | null
      gap: number | null
      charged_positions: number | null
      charge_amount: number | null
      rows: { label: string; reported: number; hova: number; net: number; cost: number; amount: number }[]
    }
  }
}

type Doc = Record<string, unknown>
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0)

async function sumMitar(db: Db, collection: string, field: string, period: string, match: Doc = {}): Promise<number | null> {
  const p = monthToYYYYMM(period)
  const [row] = await db.collection(collection).aggregate([
    { $match: match },
    { $match: { $expr: { $and: [
      { $eq: [yyyymmExprFromField('חודש_חישוב'), p] },
      { $eq: [yyyymmExprFromField('חודש_תחולה'), p] },
    ] } } },
    { $group: { _id: null, total: { $sum: { $convert: { input: `$${field}`, to: 'double', onError: 0, onNull: 0 } } }, rows: { $sum: 1 } } },
  ]).toArray()
  // אין שורות לחודש = הקובץ של החודש עוד לא נטען (null), להבדיל מסכום 0.
  return row ? row.total : null
}

export async function loadSettings(db: Db): Promise<KgSettings> {
  const doc = await db.collection('AUTH_SETTINGS').findOne({ _id: SETTINGS_ID as unknown as never })
  if (!doc) return { ...DEFAULT_SETTINGS }
  return {
    deviation_class_size: n(doc.deviation_class_size) || DEFAULT_SETTINGS.deviation_class_size,
    aide_threshold: n(doc.aide_threshold) || DEFAULT_SETTINGS.aide_threshold,
    aide_topic: n(doc.aide_topic) || DEFAULT_SETTINGS.aide_topic,
    authority_code: s(doc.authority_code) || DEFAULT_SETTINGS.authority_code,
    authority_name: s(doc.authority_name) || DEFAULT_SETTINGS.authority_name,
  }
}

export async function buildKgReport(db: Db, period: string): Promise<KgReport> {
  const settings = await loadSettings(db)
  const sy = schoolYearStart(period)

  const [iturAll, mazevet, amhiAll, shguimAll, metas] = await Promise.all([
    db.collection(FILE_TYPES.itur.collection).find({ period }).toArray(),
    db.collection(FILE_TYPES.mazevet.collection).find({ period }).toArray(),
    db.collection(FILE_TYPES.amhi.collection).find({ period }).toArray(),
    db.collection(FILE_TYPES.shguim.collection).find({ period }).toArray(),
    db.collection('AUTH_FILES').find({ period }).toArray(),
  ])

  // ── סינון למוטב הרשות ──────────────────────────────────────────────────
  // אמח"י: לפי סמל/שם המוטב בשורה. איתור ושגויים: רק תלמידים בגני המוטב (לפי אמח"י של החודש).
  // מצבת נשארת מלאה לחיפוש (תלמיד של הרשות יכול להופיע במצבת בגן אחר); הספירה לגן מוגבלת לגני המוטב.
  const auth = { code: settings.authority_code, name: settings.authority_name }
  const amhiHasMutav = amhiAll.some(r => matchesAuthority(r.mutav_code, r.mutav_name, auth) !== null)
  const amhi = amhiHasMutav ? amhiAll.filter(r => matchesAuthority(r.mutav_code, r.mutav_name, auth) === true) : amhiAll
  const authKgs = amhiHasMutav && amhi.length > 0 ? new Set(amhi.map(r => s(r.mosad_code))) : null
  const itur = authKgs ? iturAll.filter(r => authKgs.has(s(r.mosad_code))) : iturAll

  // סמלים באיתור שהוצאו מהחישוב — לדוח (שם הגן מהאיתור, ואם אין — מאמח"י)
  const amhiAllByMosad = new Map(amhiAll.map(r => [s(r.mosad_code), r]))
  const excludedMap = new Map<string, ExcludedKg & { inAmhi: boolean }>()
  if (authKgs) {
    for (const r of iturAll) {
      const code = s(r.mosad_code)
      if (authKgs.has(code)) continue
      const a = amhiAllByMosad.get(code)
      const e = excludedMap.get(code) ?? {
        mosad_code: code, mosad_name: s(r.mosad_name) || s(a?.mosad_name), students: 0,
        owner_code: s(a?.mutav_code), owner_name: s(a?.mutav_name), inAmhi: !!a,
      }
      if (!e.mosad_name) e.mosad_name = s(r.mosad_name)
      e.students++
      excludedMap.set(code, e)
    }
  }
  const byStudents = (x: ExcludedKg, y: ExcludedKg) => y.students - x.students || x.mosad_code.localeCompare(y.mosad_code)
  const strip = ({ inAmhi: _inAmhi, ...rest }: ExcludedKg & { inAmhi: boolean }): ExcludedKg => rest
  const notInAmhi = [...excludedMap.values()].filter(e => !e.inAmhi).map(strip).sort(byStudents)
  const otherOwner = [...excludedMap.values()].filter(e => e.inAmhi).map(strip).sort(byStudents)
  const shguim = authKgs ? shguimAll.filter(r => authKgs.has(s(r.mosad_code))) : shguimAll

  const files: KgReport['files'] = { itur: null, mazevet: null, amhi: null, shguim: null }
  for (const m of metas) files[s(m.type)] = { rows: n(m.rows), filename: s(m.filename), uploaded_at: m.uploaded_at instanceof Date ? m.uploaded_at.toISOString() : s(m.uploaded_at) }

  const mazevetById = new Map<string, Doc>()
  for (const r of mazevet) mazevetById.set(s(r.student_id), r)
  const amhiByMosad = new Map<string, Doc>()
  for (const r of amhi) amhiByMosad.set(s(r.mosad_code), r)
  const errorsById = new Map<string, string[]>()
  for (const r of shguim) {
    const id = s(r.student_id)
    const text = [s(r.error_code), s(r.error_desc)].filter(Boolean).join(' — ')
    errorsById.set(id, [...(errorsById.get(id) ?? []), text])
  }

  // ── בדיקה לכל תלמיד ─────────────────────────────────────────────────────
  const students: StudentCheck[] = itur.map(r => {
    const id = s(r.student_id)
    const mosad = s(r.mosad_code)
    const mz = mazevetById.get(id)
    const mzMosad = mz ? s(mz.mosad_code) : null
    return {
      student_id: id,
      first_name: s(r.first_name),
      last_name: s(r.last_name),
      mosad_code: mosad,
      mosad_name: s(r.mosad_name) || s(amhiByMosad.get(mosad)?.mosad_name),
      birth_date: s(r.birth_date),
      age_group: ageGroup(s(r.birth_date), sy),
      sug_hinuch: s(amhiByMosad.get(mosad)?.sug_hinuch),
      mazevet_mosad: mzMosad,
      status: !mz ? 'לא במצבת' : mzMosad === mosad ? 'תקין' : 'במצבת בגן אחר',
      errors: errorsById.get(id) ?? [],
    }
  })
  const iturIds = new Set(students.map(x => x.student_id))
  const errorsOutsideItur = [...errorsById.keys()].filter(id => !iturIds.has(id)).length

  // ── טבלה לכל גן ─────────────────────────────────────────────────────────
  const kg = new Map<string, KgRow>()
  const row = (code: string): KgRow => {
    let k = kg.get(code)
    if (!k) {
      const a = amhiByMosad.get(code)
      k = {
        mosad_code: code, mosad_name: s(a?.mosad_name), sug_hinuch: s(a?.sug_hinuch),
        itur_total: 0, itur_age3: 0, itur_age4: 0, itur_hova: 0, itur_other: 0,
        mazevet_total: 0, mazevet_trom: 0, mazevet_hova: 0,
        amhi_34: a ? n(a.assigned_34) : null, amhi_56: a ? n(a.assigned_56) : null,
        amhi_wrong: a && (a.wrong_34 != null || a.wrong_56 != null) ? n(a.wrong_34) + n(a.wrong_56) : null,
        deviation_entitlement: 0, aide_eligible: false, mazevet_trom_over: false,
        wrong_students: 0, not_in_mazevet: 0, other_kg_in_mazevet: 0,
        in_itur: false, in_amhi: !!a,
      }
      kg.set(code, k)
    }
    return k
  }
  for (const st of students) {
    const k = row(st.mosad_code)
    k.in_itur = true
    if (!k.mosad_name) k.mosad_name = st.mosad_name
    k.itur_total++
    if (st.age_group === 'גיל 3') k.itur_age3++
    else if (st.age_group === 'גיל 4') k.itur_age4++
    else if (st.age_group === 'חובה') k.itur_hova++
    else k.itur_other++
    if (st.errors.length) k.wrong_students++
    if (st.status === 'לא במצבת') k.not_in_mazevet++
    if (st.status === 'במצבת בגן אחר') k.other_kg_in_mazevet++
  }
  for (const r of mazevet) {
    const code = s(r.mosad_code)
    // רק גנים שמופיעים באיתור או באמח"י — המצבת עשויה לכלול גם בתי ספר
    if (!kg.has(code) && !amhiByMosad.has(code)) continue
    const k = row(code)
    if (!k.mosad_name) k.mosad_name = s(r.mosad_name)
    k.mazevet_total++
    const lvl = mazevetLevel(s(r.kita))
    if (lvl === 'טרום') k.mazevet_trom++
    else if (lvl === 'חובה') k.mazevet_hova++
  }
  for (const code of amhiByMosad.keys()) row(code)

  for (const k of kg.values()) {
    // זכאות לילדי סטייה: בגן מיוחד, התקן פחות מספר הילדים באיתור. גן מיוחד בלי ילדים באיתור לא נספר,
    // כמו בגיליון (שם הטבלה נבנית מהאיתור). זכאות שלילית (גן מעל התקן) נחשבת 0.
    k.deviation_entitlement = isSpecialEd(k.sug_hinuch) && k.in_itur
      ? Math.max(0, settings.deviation_class_size - k.itur_total) : 0
    k.aide_eligible = (k.amhi_34 ?? 0) >= settings.aide_threshold
    k.mazevet_trom_over = k.mazevet_trom >= settings.aide_threshold
  }
  const kindergartens = [...kg.values()].sort((a, b) => a.mosad_name.localeCompare(b.mosad_name, 'he'))

  // ── מתוקצבים מקבצי המיתר ─────────────────────────────────────────────────
  const [gy003, gy019Hova, gy019Dev, aideUnits] = await Promise.all([
    sumMitar(db, 'GY003', 'מספר_ילדים', period),
    sumMitar(db, 'GY019', 'מספר_ילדי_חובה', period),
    sumMitar(db, 'GY019', 'ילדי_סטיה', period),
    sumMitar(db, 'MUCARIM', 'מספר_יחידות', period, { קוד_נושא: { $in: [settings.aide_topic, String(settings.aide_topic)] } }),
  ])

  // חיוב גננות: שורות GY033 של החודש (חישוב = תחולה = החודש)
  const p = monthToYYYYMM(period)
  const gy033 = await db.collection('GY033').aggregate([
    { $match: { $expr: { $and: [
      { $eq: [yyyymmExprFromField('חודש_חישוב'), p] },
      { $eq: [yyyymmExprFromField('חודש_תחולה'), p] },
    ] } } },
  ]).toArray()
  const teacherRows = gy033.map(r => ({
    label: s(r['תאור_תת_נושא']),
    reported: n(r['מספר_משרות_מדווחות']),
    hova: n(r['מספר_גננות_בגני_חובה']),
    net: n(r["סה'כ_גננותעדיפות"]),
    cost: n(r['עלות']),
    amount: n(r['סכום_מחושב']),
  }))
  // "קיזוז גננות חרדי": חיוב בלי משרות מדווחות — המשרות מופיעות רק בשדה הנטו
  const teachersActual = gy033.length === 0 ? null
    : teacherRows.reduce((t, r) => t + r.reported + (r.reported === 0 && r.hova === 0 ? Math.abs(r.net) : 0), 0)
  const amhiCount = kindergartens.filter(k => k.in_amhi).length
  const iturCount = kindergartens.filter(k => k.in_itur).length
  const teachersRequired = amhiCount > 0 ? amhiCount : iturCount > 0 ? iturCount : null

  const authority = students.length
  const budgeted = gy003 === null && gy019Hova === null ? null : (gy003 ?? 0) + (gy019Hova ?? 0)
  const eligible = kindergartens.filter(k => k.aide_eligible).length
  // סייעת שנייה: חודש בלי שורות לנושא בקובץ המוכרים נחשב 0 מתוקצבים — אם קובץ המוכרים של החודש נטען.
  const mucarimLoaded = aideUnits !== null || (await sumMitar(db, 'MUCARIM', 'מספר_יחידות', period)) !== null
  const aideBudgeted = aideUnits ?? (mucarimLoaded ? 0 : null)
  const entitlement = kindergartens.reduce((t, k) => t + k.deviation_entitlement, 0)

  return {
    period,
    school_year_start: sy,
    settings,
    files,
    students,
    kindergartens,
    errors_outside_itur: errorsOutsideItur,
    scope: {
      authority_code: auth.code,
      authority_name: auth.name,
      amhi_has_mutav: amhiHasMutav,
      amhi_total: amhiAll.length, amhi_kept: amhi.length,
      itur_total: iturAll.length, itur_kept: itur.length,
      shguim_total: shguimAll.length, shguim_kept: shguim.length,
      authority_kindergartens: authKgs ? authKgs.size : 0,
      not_in_amhi: notInAmhi,
      other_owner: otherOwner,
    },
    summary: {
      children: {
        authority,
        budgeted_gy003: gy003,
        budgeted_gy019_hova: gy019Hova,
        budgeted,
        gap: budgeted === null ? null : authority - budgeted,
        wrong_kindergartens: kindergartens.filter(k => k.wrong_students > 0).length,
        wrong_students: students.filter(x => x.errors.length > 0).length,
        not_in_mazevet: students.filter(x => x.status === 'לא במצבת').length,
        other_kg_in_mazevet: students.filter(x => x.status === 'במצבת בגן אחר').length,
      },
      aide: {
        eligible,
        budgeted: aideBudgeted,
        gap: aideBudgeted === null ? null : eligible - aideBudgeted,
        amhi_trom_students: kindergartens.filter(k => k.aide_eligible).reduce((t, k) => t + (k.amhi_34 ?? 0), 0),
        mazevet_trom_students: kindergartens.filter(k => k.mazevet_trom_over).reduce((t, k) => t + k.mazevet_trom, 0),
        mazevet_eligible: kindergartens.filter(k => k.mazevet_trom_over).length,
      },
      deviation: {
        entitlement,
        budgeted: gy019Dev,
        gap: gy019Dev === null ? null : entitlement - gy019Dev,
        special_kindergartens: kindergartens.filter(k => isSpecialEd(k.sug_hinuch) && k.in_itur).length,
      },
      teachers: {
        required: teachersRequired,
        required_source: amhiCount > 0 ? 'amhi' : iturCount > 0 ? 'itur' : null,
        actual: teachersActual,
        gap: teachersRequired === null || teachersActual === null ? null : teachersRequired - teachersActual,
        charged_positions: gy033.length === 0 ? null : Math.abs(teacherRows.reduce((t, r) => t + r.net, 0)),
        charge_amount: gy033.length === 0 ? null : teacherRows.reduce((t, r) => t + r.amount, 0),
        rows: teacherRows,
      },
    },
  }
}
