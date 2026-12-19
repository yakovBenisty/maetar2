import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getDb } from '@/lib/mongo'
import { buildKgReport, loadSettings, SETTINGS_ID, type KgSettings } from '@/lib/kindergarten-control'

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })
  const period = req.nextUrl.searchParams.get('period') ?? ''
  if (!PERIOD_RE.test(period)) return NextResponse.json({ ok: false, error: 'חודש לא תקין' }, { status: 400 })
  try {
    const db = await getDb()
    const report = await buildKgReport(db, period)
    return NextResponse.json({ ok: true, report })
  } catch (e) {
    console.error('[kindergarten-control]', e)
    return NextResponse.json({ ok: false, error: 'שגיאה בחישוב בקרת הגנים' }, { status: 500 })
  }
}

// הגדרות החישוב: תקן גן מיוחד (ילדי סטייה), סף ילדי השלמה, סף לסייעת שנייה, קוד נושא סייעת שנייה, מוטב הרשות.
export async function PUT(req: NextRequest) {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })
  const body = await req.json().catch(() => null) as Partial<KgSettings> | null
  const db = await getDb()
  const current = await loadSettings(db)
  const int = (v: unknown, min: number, max: number, fallback: number) => {
    const x = Number(v)
    return Number.isInteger(x) && x >= min && x <= max ? x : fallback
  }
  const next: KgSettings = {
    deviation_class_size: int(body?.deviation_class_size, 1, 100, current.deviation_class_size),
    completion_class_size: int(body?.completion_class_size, 1, 100, current.completion_class_size),
    aide_threshold: int(body?.aide_threshold, 1, 100, current.aide_threshold),
    aide_topic: int(body?.aide_topic, 1, 99999, current.aide_topic),
    authority_code: /^\d{4,10}$/.test(String(body?.authority_code ?? '').trim()) ? String(body!.authority_code).trim() : current.authority_code,
    authority_name: String(body?.authority_name ?? '').trim().slice(0, 100) || current.authority_name,
  }
  await db.collection('AUTH_SETTINGS').updateOne(
    { _id: SETTINGS_ID as unknown as never },
    { $set: { ...next, updated_by: email, updated_at: new Date() } },
    { upsert: true },
  )
  return NextResponse.json({ ok: true, settings: next })
}
