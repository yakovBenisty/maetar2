import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { getDb } from '@/lib/mongo'
import { saveEligibility, ELIGIBILITY_KINDS, type EligibilityKind } from '@/lib/kindergarten-control'

// סימון ידני של זכאות גן לילדי סטייה / ילדי השלמה. נשמר לפי סמל מוסד ותקף לכל החודשים עד שמשנים.
export async function PUT(req: NextRequest) {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 })
  const body = await req.json().catch(() => null) as { kind?: string; mosad_code?: string; eligible?: unknown; note?: unknown } | null
  const kind = body?.kind as EligibilityKind
  const code = String(body?.mosad_code ?? '').trim()
  if (!ELIGIBILITY_KINDS.includes(kind)) return NextResponse.json({ ok: false, error: 'סוג זכאות לא תקין' }, { status: 400 })
  if (!/^[0-9A-Za-z-]{1,20}$/.test(code)) return NextResponse.json({ ok: false, error: 'סמל מוסד לא תקין' }, { status: 400 })
  if (typeof body?.eligible !== 'boolean') return NextResponse.json({ ok: false, error: 'חסר ערך זכאות' }, { status: 400 })
  const note = String(body?.note ?? '').trim().slice(0, 300)
  try {
    const db = await getDb()
    await saveEligibility(db, kind, code, body.eligible, note, email)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[kindergarten-control/eligibility]', e)
    return NextResponse.json({ ok: false, error: 'שגיאה בשמירת הזכאות' }, { status: 500 })
  }
}
