import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { listCalcMonths, runAudit } from '@/lib/audit';

// דוח בקרה לפי אפיון v2 — הלוגיקה ב-lib/audit.ts.
// בלי calc_month: רשימת חודשי החישוב הזמינים. עם calc_month (YYYY-MM): הדוח.

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.email) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 });
  try {
    const db = await getDb();
    const calc = req.nextUrl.searchParams.get('calc_month');
    if (!calc) return NextResponse.json({ ok: true, months: await listCalcMonths(db) });
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(calc))
      return NextResponse.json({ ok: false, error: 'חודש חישוב לא תקין' }, { status: 400 });
    const result = await runAudit(db, calc);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[audit]', error);
    return NextResponse.json({ ok: false, error: 'שגיאה בהפקת דוח הבקרה' }, { status: 500 });
  }
}
