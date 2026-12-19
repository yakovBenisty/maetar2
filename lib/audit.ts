import type { Db } from 'mongodb'
import { COLLECTION_DEFAULTS } from '@/lib/collection-defaults'
import { yyyymmExprFromField } from '@/lib/report-date-utils'
import { guideCollection } from '@/lib/budget-topics'

/**
 * דוח בקרה — אפיון v2 (פרויקט "דוח מיתר"):
 *  - שורות חשבונית של חודש החישוב עם הפרש ≠ 0, מקובצות לנושא + חודש תחולה.
 *  - בקרה 1 (שוטף, תחולה = חישוב): כמות בלבד, מול השוטף של חודש החישוב האחרון שבו שולם שוטף לנושא.
 *  - בקרה 2, שולם > 0: השוואה מלאה (כמות + תעריף + סך הכל) מול הפעם האחרונה שהנושא שולם לאותה תחולה.
 *  - בקרה 2, שולם = 0 (תשלום ראשון לתחולה): כמויות, מול השוטף של החודש האחרון (כמו בקרה 1).
 *  - אין חודש השוואה → "נושא חדש". נושא בלי קובץ מפורט ממופה → מוצג בנפרד, לא נעלם.
 * חודש ההשוואה נקבע מהחשבוניות; ההשוואה עצמה בקובץ המפורט, ברמת תת נושא + מוסד.
 * המערכת מציגה הפרשים לבקרה אנושית — אין ספי חריגה.
 */

export type ControlKind = 'shotef' | 'retro_full' | 'retro_first'

export interface Cell { curr: number; prev: number; diff: number }

export interface AuditRow {
  subtopic: string
  institution: string
  values: Record<string, Cell>
  has_diff: boolean
}

export interface AuditItem {
  tachula: string
  kind: ControlKind
  compare_month: string | null
  compare_tachula: string | null
  payment: number
  shulam: number
  qty_fields: string[]
  rate_fields: string[]
  total_fields: string[]
  /** השדות שהושוו בפועל (כמות בלבד, או כמות + תעריף + סך הכל) */
  compared: string[]
  subtopic_fields: string[]
  institution_fields: string[]
  rows: AuditRow[]
  totals: Record<string, Cell>
  has_diff: boolean
  note: string | null
}

export interface AuditTopic {
  code: string
  name: string | null
  collection: string
  items: AuditItem[]
  has_diff: boolean
  total_payment: number
  /** config = לפי מיפוי הנושאים; guide = שויך אוטומטית לפי אוגדן המשרד */
  mapped_by: 'config' | 'guide'
}

export interface UnmappedTopic { code: string; name: string | null; collection: string | null; reason: string; items: { tachula: string; payment: number; shulam: number }[] }

export interface AuditResult {
  calc_month: string
  control1: AuditTopic[]
  control2: AuditTopic[]
  new_topics: AuditTopic[]
  unmapped: UnmappedTopic[]
  invoice_total: number
}

/** תעריף וסך הכל לכל קובץ מפורט. כמות — מהגדרת הנושא, ואם ריקה מברירת המחדל של הקובץ. */
const RATE_TOTAL: Record<string, { qty?: string[]; rate: string[]; total: string[] }> = {
  MUCARIM:  { rate: ['עלות', 'אחוז'], total: ['סכום_מחושב'] },
  SHARATIM: { rate: ['עלות'], total: ['סכום_מחושב'] },
  GY003:    { rate: ['עלות', 'אחוז'], total: ['סכום_מחושב'] },
  GY019:    { rate: ['עלות'], total: ['סכום_מחושב'] },
  // GY033: עמודות ההשוואה מגיליון "בדיקות" של מיתר
  GY033:    { qty: ['מספר_משרות_מדווחות', 'מספר_גננות_בגני_חובה', "סה'כ_גננותעדיפות", 'סך_משרות'], rate: ['עלות'], total: ['סכום_מחושב'] },
  SHEFI:    { rate: ['עלות', 'אחוז_השתתפות'], total: ['סכום_מחושב'] },
  MOADON:   { qty: ['מספר_מועדוניות'], rate: ['עלות', 'אחוז_השתתפות'], total: ['סכום_מחושב'] },
  HASAOT:   { rate: ['מקדם_התיקרות', 'מקדם_מימון'], total: ['סכום_מחושב'] },
  YADANIIM: { qty: ['סכום_מחושב'], rate: [], total: [] },
  MUTAVIM:  { qty: ['מספר_יחידות'], rate: ['עלות', 'אחוז_השתתפות'], total: ['סכום_מחושב'] },
}
const EXCLUDED_COLLECTIONS = new Set(['HASNET'])
const TIME_FIELDS = new Set(['חודש_תחולה', 'חודש_חישוב', 'קוד_נושא'])
const EPS = 0.005

const ymStr = (n: number) => `${Math.floor(n / 100)}-${String(n % 100).padStart(2, '0')}`
const ymNum = (s: string) => { const [y, m] = s.split('-').map(Number); return y * 100 + m }

/** סינון חודש בשדה שנשמר בפורמטים שונים (Date / YYYYMM / מחרוזת) — ידידותי לאינדקס. */
function monthFilter(field: string, ym: string): Record<string, unknown> {
  const [y, mo] = ym.split('-').map(Number)
  const n = y * 100 + mo
  return { $or: [
    { [field]: { $gte: new Date(Date.UTC(y, mo - 1, 1)), $lt: new Date(Date.UTC(y, mo, 1)) } },
    { [field]: n }, { [field]: String(n) }, { [field]: ym }, { [field]: `${y}/${String(mo).padStart(2, '0')}` },
  ] }
}

const codeAlts = (code: string): (string | number)[] => {
  const n = parseInt(code, 10)
  return isNaN(n) ? [code] : [...new Set<string | number>([code, String(n), n])]
}

/** חודשי החישוב הזמינים בחשבוניות (מהחדש לישן). */
export async function listCalcMonths(db: Db): Promise<string[]> {
  const rows = await db.collection('CHESHBONIT').aggregate([
    { $group: { _id: yyyymmExprFromField('חודש_חישוב') } },
  ]).toArray()
  return rows.map(r => r._id).filter((v): v is number => typeof v === 'number' && v > 190000).sort((a, b) => b - a).map(ymStr)
}

export async function runAudit(db: Db, calcMonth: string): Promise<AuditResult> {
  const P = ymNum(calcMonth)

  // ── כל ההיסטוריה של החשבוניות (הפרש ≠ 0), לפי נושא × חודש חישוב × תחולה ─────
  const hist = await db.collection('CHESHBONIT').aggregate([
    { $match: { הפרש_לתשלום: { $nin: [0, null, '0', ''] } } },
    { $group: {
      _id: { code: { $toString: '$קוד_נושא' }, c: yyyymmExprFromField('חודש_חישוב'), t: yyyymmExprFromField('חודש_תחולה') },
      pay: { $sum: { $convert: { input: '$הפרש_לתשלום', to: 'double', onError: 0, onNull: 0 } } },
      shulam: { $sum: { $convert: { input: '$שולם', to: 'double', onError: 0, onNull: 0 } } },
      name: { $first: '$תאור_נושא' },
    } },
  ]).toArray()

  type H = { code: string; c: number; t: number; pay: number; shulam: number; name: string }
  const byCode = new Map<string, H[]>()
  for (const r of hist) {
    const h: H = { code: String(r._id.code ?? '').trim(), c: r._id.c, t: r._id.t, pay: r.pay, shulam: r.shulam, name: String(r.name ?? '') }
    if (!h.code || typeof h.c !== 'number' || typeof h.t !== 'number') continue
    byCode.set(h.code, [...(byCode.get(h.code) ?? []), h])
  }

  const [configs, noseme] = await Promise.all([
    db.collection('TOPIC_CONFIG').find({}).toArray(),
    db.collection('NOSEME').find({}, { projection: { _id: 0, code: 1, name: 1 } }).toArray(),
  ])
  const cfgMap = new Map(configs.map(c => [String(c.code ?? '').trim(), c]))
  const names = new Map(noseme.map(d => [String(d.code ?? '').trim(), String(d.name ?? '')]))

  const control1: AuditTopic[] = [], control2: AuditTopic[] = [], newTopics: AuditTopic[] = []
  const unmapped: UnmappedTopic[] = []
  let invoiceTotal = 0
  const pending: { code: string; name: string | null; collection: string; mappedBy: 'config' | 'guide'; jobs: (() => Promise<void>)[]; topicItems: { item: AuditItem; isNew: boolean }[] }[] = []

  for (const [code, rows] of byCode) {
    const current = rows.filter(r => r.c === P)
    if (current.length === 0) continue
    invoiceTotal += current.reduce((t, r) => t + r.pay, 0)
    const name = names.get(code) || current[0].name || null
    const cfg = cfgMap.get(code)
    const cfgCollection = String(cfg?.check_collection ?? '').trim()
    // נושא בלי קובץ במיפוי — שיוך לפי אוגדן המשרד (מודל במת"מ → קובץ מית"ר)
    const collection = cfgCollection || guideCollection(code) || ''
    const mappedBy: 'config' | 'guide' = cfgCollection ? 'config' : 'guide'

    if (!collection || EXCLUDED_COLLECTIONS.has(collection) || cfg?.exclude_from_audit) {
      unmapped.push({
        code, name, collection: collection || null,
        reason: !collection ? 'אין קובץ מפורט במיפוי ולא באוגדן המשרד' : EXCLUDED_COLLECTIONS.has(collection) ? `${collection} מוחרג מהבקרה` : 'הוחרג מהבקרה בהגדרות הנושא',
        items: current.sort((a, b) => b.t - a.t).map(r => ({ tachula: ymStr(r.t), payment: r.pay, shulam: r.shulam })),
      })
      continue
    }

    const def = COLLECTION_DEFAULTS[collection]
    const rt = RATE_TOTAL[collection] ?? { rate: [], total: ['סכום_מחושב'] }
    const cfgQty = (cfg?.quantity_fields as string[] | undefined) ?? []
    const qty = cfgQty.length ? cfgQty : (rt.qty ?? def?.quantity_fields ?? [])
    const rate = rt.rate
    const extra = ((cfg?.compare_fields as string[] | undefined) ?? []).filter(f => !qty.includes(f) && !rate.includes(f))
    const total = [...new Set([...rt.total, ...extra])].filter(f => !qty.includes(f))
    const groupBy = ((cfg?.group_by as string[] | undefined)?.length ? cfg!.group_by as string[] : def?.group_by ?? []).filter(f => !TIME_FIELDS.has(f))
    const subFields = ((cfg?.subtopic_fields as string[] | undefined)?.length ? cfg!.subtopic_fields as string[] : def?.subtopic_fields ?? []).filter(f => groupBy.includes(f))
    const instFields = groupBy.filter(f => !subFields.includes(f))

    // חודש ההשוואה לשוטף: חודש החישוב האחרון שבו שולם שוטף (תחולה = חישוב)
    const shotefCompare = rows.filter(r => r.c < P && r.t === r.c).reduce<number | null>((m, r) => (m === null || r.c > m ? r.c : m), null)

    const topicItems: { item: AuditItem; isNew: boolean }[] = []
    const jobs: (() => Promise<void>)[] = []
    for (const r of current.sort((a, b) => b.t - a.t)) {
      const kind: ControlKind = r.t === P ? 'shotef' : r.shulam !== 0 ? 'retro_full' : 'retro_first'
      let cmpCalc: number | null, cmpTach: number | null
      if (kind === 'retro_full') {
        cmpCalc = rows.filter(x => x.c < P && x.t === r.t).reduce<number | null>((m, x) => (m === null || x.c > m ? x.c : m), null)
        cmpTach = cmpCalc === null ? null : r.t
      } else {
        cmpCalc = shotefCompare
        cmpTach = shotefCompare
      }
      const compared = kind === 'retro_full' ? [...qty, ...rate, ...total] : [...qty]
      jobs.push(async () => {
      const item = await compareItem(db, {
        collection, code, calc: P, tach: r.t, cmpCalc, cmpTach,
        compared, rate, subFields, instFields,
      })
      topicItems.push({
        isNew: cmpCalc === null,
        item: {
          tachula: ymStr(r.t), kind,
          compare_month: cmpCalc === null ? null : ymStr(cmpCalc),
          compare_tachula: cmpTach === null ? null : ymStr(cmpTach),
          payment: r.pay, shulam: r.shulam,
          qty_fields: qty, rate_fields: kind === 'retro_full' ? rate : [], total_fields: kind === 'retro_full' ? total : [],
          compared: item.compared,
          subtopic_fields: subFields, institution_fields: instFields,
          rows: item.rows, totals: item.totals,
          has_diff: cmpCalc !== null && item.rows.some(x => x.has_diff),
          note: qty.length === 0 && kind !== 'retro_full' ? 'לא הוגדר שדה כמות לנושא — אין מה להשוות' : item.note,
        },
      })
      })
    }
    pending.push({ code, name, collection, mappedBy, jobs, topicItems })
  }

  // ההשוואות בקבצים המפורטים רצות במקביל (עד 8 בכל פעם)
  const allJobs = pending.flatMap(p => p.jobs)
  for (let i = 0; i < allJobs.length; i += 8) await Promise.all(allJobs.slice(i, i + 8).map(j => j()))

  for (const { code, name, collection, mappedBy, topicItems } of pending) {
    const order = (x: { item: AuditItem }) => x.item.tachula
    topicItems.sort((a, b) => order(b).localeCompare(order(a)))

    const mk = (items: AuditItem[]): AuditTopic => ({
      code, name, collection, items, mapped_by: mappedBy,
      has_diff: items.some(i => i.has_diff),
      total_payment: items.reduce((t, i) => t + Math.abs(i.payment), 0),
    })
    const c1 = topicItems.filter(x => !x.isNew && x.item.kind === 'shotef').map(x => x.item)
    const c2 = topicItems.filter(x => !x.isNew && x.item.kind !== 'shotef').map(x => x.item)
    const nw = topicItems.filter(x => x.isNew).map(x => x.item)
    if (c1.length) control1.push(mk(c1))
    if (c2.length) control2.push(mk(c2))
    if (nw.length) newTopics.push(mk(nw))
  }

  const sortTopics = (a: AuditTopic, b: AuditTopic) => (a.has_diff !== b.has_diff ? (a.has_diff ? -1 : 1) : b.total_payment - a.total_payment)
  control1.sort(sortTopics); control2.sort(sortTopics); newTopics.sort(sortTopics)
  unmapped.sort((a, b) => Math.abs(b.items.reduce((t, i) => t + i.payment, 0)) - Math.abs(a.items.reduce((t, i) => t + i.payment, 0)))

  return { calc_month: calcMonth, control1, control2, new_topics: newTopics, unmapped, invoice_total: invoiceTotal }
}

async function compareItem(db: Db, a: {
  collection: string; code: string; calc: number; tach: number; cmpCalc: number | null; cmpTach: number | null
  compared: string[]; rate: string[]; subFields: string[]; instFields: string[]
}): Promise<{ rows: AuditRow[]; totals: Record<string, Cell>; compared: string[]; note: string | null }> {
  const keyFields = [...a.subFields, ...a.instFields]
  const pipeline = (calc: number, tach: number) => {
    const id: Record<string, string> = {}
    for (const f of keyFields) id[f] = `$${f}`
    const group: Record<string, unknown> = { _id: keyFields.length ? id : null }
    // תעריף: ממוצע (בקבוצה יש בדרך כלל שורה אחת); כמות וסכומים: סכום
    for (const f of a.compared) group[f] = { [a.rate.includes(f) ? '$avg' : '$sum']: { $convert: { input: `$${f}`, to: 'double', onError: null, onNull: null } } }
    return [
      { $match: { $and: [monthFilter('חודש_חישוב', ymStr(calc)), monthFilter('חודש_תחולה', ymStr(tach)), { קוד_נושא: { $in: codeAlts(a.code) } }] } },
      { $group: group },
    ]
  }
  const [curr, prev] = await Promise.all([
    db.collection(a.collection).aggregate(pipeline(a.calc, a.tach)).toArray(),
    a.cmpCalc !== null && a.cmpTach !== null ? db.collection(a.collection).aggregate(pipeline(a.cmpCalc, a.cmpTach)).toArray() : Promise.resolve([]),
  ])

  // שדה שאין בו נתון (או שכולו 0) בשני החודשים לא מוצג
  const present = a.compared.filter(f => [...curr, ...prev].some(d => d[f] !== null && d[f] !== undefined && Number(d[f]) !== 0))
  const key = (d: Record<string, unknown>) => JSON.stringify(d._id ?? null)
  const cm = new Map(curr.map(d => [key(d), d])), pm = new Map(prev.map(d => [key(d), d]))
  const label = (d: Record<string, unknown> | undefined, fields: string[]) =>
    fields.map(f => String((d?._id as Record<string, unknown> | null)?.[f] ?? '')).filter(Boolean).join(' / ')

  const rows: AuditRow[] = []
  const totals: Record<string, Cell> = {}
  for (const f of present) totals[f] = { curr: 0, prev: 0, diff: 0 }
  for (const k of new Set([...cm.keys(), ...pm.keys()])) {
    const c = cm.get(k), p = pm.get(k)
    const values: Record<string, Cell> = {}
    let hasDiff = false
    for (const f of present) {
      const cv = Number(c?.[f] ?? 0) || 0, pv = Number(p?.[f] ?? 0) || 0
      const diff = cv - pv
      values[f] = { curr: cv, prev: pv, diff }
      if (Math.abs(diff) > EPS) hasDiff = true
      if (!a.rate.includes(f)) { totals[f].curr += cv; totals[f].prev += pv; totals[f].diff += diff }
    }
    rows.push({ subtopic: label(c ?? p, a.subFields), institution: label(c ?? p, a.instFields), values, has_diff: hasDiff })
  }
  for (const f of a.rate) delete totals[f]   // ממוצע/סכום תעריפים בין מוסדות אינו בעל משמעות
  rows.sort((x, y) => x.subtopic.localeCompare(y.subtopic, 'he') || x.institution.localeCompare(y.institution, 'he'))

  let note: string | null = null
  if (curr.length === 0) note = `אין שורות ב-${a.collection} לחודש החישוב ולתחולה הזו — ייתכן שהקובץ לא נטען`
  else if (a.cmpCalc !== null && prev.length === 0) note = `אין שורות ב-${a.collection} בחודש ההשוואה`
  return { rows, totals, compared: present, note }
}
