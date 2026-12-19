import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getDb } from '@/lib/mongo'
import {
  FILE_TYPES, FILE_TYPE_ORDER, normCode, toNumber, cellText, matchesAuthority,
  type AuthFileType, type RowFilter,
} from '@/lib/authority-files'
import { loadSettings } from '@/lib/kindergarten-control'

// קבצי רשות לבקרת גני ילדים. הקובץ עצמו נקרא בדפדפן; לכאן מגיעות רק השורות אחרי מיפוי וסינון,
// ורק עם השדות שהוגדרו ב-FILE_TYPES. טעינה חוזרת של אותו סוג קובץ לאותו חודש מחליפה את הקודמת.

const META = 'AUTH_FILES'
const MAPPINGS = 'AUTH_FILE_MAPPINGS'
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const MAX_ROWS = 200000

function isType(t: unknown): t is AuthFileType {
  return typeof t === 'string' && (FILE_TYPE_ORDER as string[]).includes(t)
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })

  const period = req.nextUrl.searchParams.get('period') ?? ''
  const db = await getDb()
  const [metas, mappings, periods] = await Promise.all([
    PERIOD_RE.test(period)
      ? db.collection(META).find({ period }, { projection: { _id: 0 } }).toArray()
      : Promise.resolve([]),
    db.collection(MAPPINGS).find({}, { projection: { _id: 0 } }).toArray(),
    db.collection(META).distinct('period'),
  ])
  // מוטב הרשות וגני המוטב לפי אמח"י של החודש — כדי להראות בטעינה אילו שורות שייכות לרשות
  const settings = await loadSettings(db)
  const authority = { code: settings.authority_code, name: settings.authority_name }
  let authorityKindergartens: string[] | null = null
  let amhiCodes: string[] = []
  if (PERIOD_RE.test(period)) {
    const amhi = await db.collection(FILE_TYPES.amhi.collection)
      .find({ period }, { projection: { _id: 0, mosad_code: 1, mutav_code: 1, mutav_name: 1 } }).toArray()
    amhiCodes = amhi.map(r => String(r.mosad_code))
    if (amhi.some(r => matchesAuthority(r.mutav_code, r.mutav_name, authority) !== null))
      authorityKindergartens = amhi.filter(r => matchesAuthority(r.mutav_code, r.mutav_name, authority) === true).map(r => String(r.mosad_code))
  }
  return NextResponse.json({
    ok: true,
    files: metas,
    mappings,
    periods: (periods as string[]).sort().reverse(),
    authority,
    authorityKindergartens,
    amhiCodes,
  })
}

export async function POST(req: NextRequest) {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })

  const body = await req.json().catch(() => null) as {
    type?: unknown; period?: unknown; filename?: unknown; mapping?: unknown
    filters?: unknown; rows?: unknown; sourceRows?: unknown
  } | null
  if (!body) return NextResponse.json({ ok: false, error: 'בקשה לא תקינה' }, { status: 400 })

  const { type, period } = body
  if (!isType(type)) return NextResponse.json({ ok: false, error: 'סוג קובץ לא מוכר' }, { status: 400 })
  if (typeof period !== 'string' || !PERIOD_RE.test(period))
    return NextResponse.json({ ok: false, error: 'חודש לא תקין' }, { status: 400 })
  if (!Array.isArray(body.rows) || body.rows.length === 0)
    return NextResponse.json({ ok: false, error: 'אין שורות לטעינה' }, { status: 400 })
  if (body.rows.length > MAX_ROWS)
    return NextResponse.json({ ok: false, error: `יותר מ-${MAX_ROWS.toLocaleString()} שורות` }, { status: 400 })

  const def = FILE_TYPES[type]
  const mapping = (body.mapping && typeof body.mapping === 'object' ? body.mapping : {}) as Record<string, unknown>
  const missing = def.fields.filter(f => f.required && !cellText(mapping[f.key]))
  if (missing.length)
    return NextResponse.json({ ok: false, error: `חסר מיפוי לשדות: ${missing.map(f => f.label).join(', ')}` }, { status: 400 })

  // רק השדות המוגדרים נשמרים, בנרמול לפי סוג השדה. שורות בלי ערך בשדה חובה נספרות ומדולגות.
  const docs: Record<string, unknown>[] = []
  let skipped = 0
  for (const raw of body.rows as Record<string, unknown>[]) {
    const doc: Record<string, unknown> = { period }
    let ok = true
    for (const f of def.fields) {
      const v = raw?.[f.key]
      let val: unknown
      if (f.kind === 'id' || f.kind === 'mosad') val = normCode(v)
      else if (f.kind === 'number') val = cellText(v) === '' ? null : toNumber(v)
      else if (f.kind === 'date') val = /^\d{4}-\d{2}-\d{2}$/.test(cellText(v)) ? cellText(v) : ''
      else val = cellText(v).slice(0, 300)
      if (f.required && (val === '' || val === null)) { ok = false; break }
      doc[f.key] = val
    }
    if (ok) docs.push(doc); else skipped++
  }

  // ביטול כפילויות: באמח"י אותו מוסד מופיע לעתים פעמיים בשורות זהות — נשמר פעם אחת.
  let duplicates = 0
  let finalDocs = docs
  if (def.dedupeKey) {
    const seen = new Set<string>()
    finalDocs = []
    for (const d of docs) {
      const k = String(d[def.dedupeKey])
      if (seen.has(k)) { duplicates++; continue }
      seen.add(k)
      finalDocs.push(d)
    }
  }
  if (finalDocs.length === 0)
    return NextResponse.json({ ok: false, error: 'אחרי הסינון לא נשארו שורות תקינות' }, { status: 400 })

  const filters: RowFilter[] = Array.isArray(body.filters)
    ? (body.filters as RowFilter[])
        .filter(f => f && typeof f.column === 'string' && Array.isArray(f.values))
        .map(f => ({ column: f.column, values: f.values.map(String).slice(0, 5000) }))
    : []
  const cleanMapping: Record<string, string> = {}
  for (const f of def.fields) if (cellText(mapping[f.key])) cleanMapping[f.key] = cellText(mapping[f.key])

  const db = await getDb()
  const coll = db.collection(def.collection)
  await coll.deleteMany({ period })
  await coll.insertMany(finalDocs)
  const now = new Date()
  const meta = {
    type, period,
    filename: cellText(body.filename).slice(0, 300),
    rows: finalDocs.length,
    source_rows: typeof body.sourceRows === 'number' ? body.sourceRows : null,
    skipped, duplicates,
    mapping: cleanMapping, filters,
    uploaded_by: email, uploaded_at: now,
  }
  await db.collection(META).updateOne({ type, period }, { $set: meta }, { upsert: true })
  // המיפוי והסינון נזכרים לסוג הקובץ — בחודש הבא הם יוצעו מראש.
  await db.collection(MAPPINGS).updateOne(
    { type },
    { $set: { type, mapping: cleanMapping, filters, updated_at: now.toISOString(), updated_by: email } },
    { upsert: true },
  )
  return NextResponse.json({ ok: true, rows: finalDocs.length, skipped, duplicates })
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })
  const type = req.nextUrl.searchParams.get('type')
  const period = req.nextUrl.searchParams.get('period') ?? ''
  if (!isType(type) || !PERIOD_RE.test(period))
    return NextResponse.json({ ok: false, error: 'בקשה לא תקינה' }, { status: 400 })
  const db = await getDb()
  await db.collection(FILE_TYPES[type].collection).deleteMany({ period })
  await db.collection(META).deleteOne({ type, period })
  return NextResponse.json({ ok: true })
}
