import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/mongo';
import {
  BALANCING_COLLECTION, computeGaps, parseYearMonth, round2, saveDocument, topicTotals,
  validateBalancingTotal, type BalancingRow,
} from '@/lib/balancing';
import { currentUser, readBalancingForm } from '@/lib/balancing-request';

/** GET ?calc_month=YYYY-MM → topics not matched against the invoice, and the balancing rows. */
export async function GET(req: NextRequest) {
  try {
    const calcDate = parseYearMonth(req.nextUrl.searchParams.get('calc_month'));
    if (!calcDate) return NextResponse.json({ ok: false, error: 'חודש חישוב לא תקין' }, { status: 400 });
    const db = await getDb();
    const gaps = await computeGaps(db, calcDate);
    return NextResponse.json({ ok: true, gaps });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'שגיאת שרת' }, { status: 500 });
  }
}

/** POST multipart: calc_month, code, tchula, mosad_code, mosad_name, amount, seif_override, reason, file. */
export async function POST(req: NextRequest) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 });

    const form = await req.formData();
    const calcDate = parseYearMonth(String(form.get('calc_month') ?? ''));
    const tchula = parseYearMonth(String(form.get('tchula') ?? ''));
    const code = String(form.get('code') ?? '').trim();
    if (!calcDate || !tchula || !code) {
      return NextResponse.json({ ok: false, error: 'חסרים חודש חישוב, נושא או חודש תחולה' }, { status: 400 });
    }
    const { input, error } = readBalancingForm(form);
    if (!input) return NextResponse.json({ ok: false, error }, { status: 400 });
    if (!input.file) {
      return NextResponse.json({ ok: false, error: 'חובה לצרף מסמך הסבר לשורת האיזון' }, { status: 400 });
    }

    const db = await getDb();
    const totals = await topicTotals(db, calcDate, code, tchula);
    if (!totals.nose) return NextResponse.json({ ok: false, error: `נושא ${code} לא קיים בטבלת נושאים` }, { status: 400 });
    if (totals.nose.table_type !== 'מוסדות') {
      return NextResponse.json({ ok: false, error: 'שורות איזון אפשריות רק בנושאי מוסדות' }, { status: 400 });
    }
    if (totals.rows.some((r) => String(r['סמל_מוסד']) === input.mosadCode)) {
      return NextResponse.json({ ok: false, error: 'כבר קיימת שורת איזון למוסד הזה בנושא ובחודש התחולה — יש לערוך אותה' }, { status: 409 });
    }
    const newTotal = round2(totals.rows.reduce((s, r) => s + Number(r['סכום']), 0) + input.amount);
    const capError = validateBalancingTotal(totals.invoice, totals.base, totals.yadani, newTotal);
    if (capError) return NextResponse.json({ ok: false, error: capError }, { status: 400 });

    const document = await saveDocument(db, input.file, user);
    const now = new Date();
    const row: BalancingRow = {
      calc_month: calcDate,
      קוד_נושא: code,
      חודש_תחולה: tchula,
      סמל_מוסד: input.mosadCode,
      שם_מוסד: input.mosadName,
      סכום: input.amount,
      seif_override: input.seifOverride,
      reason: input.reason,
      from_suggestion: input.fromSuggestion,
      document,
      created_at: now,
      created_by: user,
      deleted_at: null,
      history: [{ at: now, by: user, action: 'create' }],
    };
    const res = await db.collection(BALANCING_COLLECTION).insertOne(row);
    return NextResponse.json({ ok: true, id: String(res.insertedId) });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'שגיאת שרת' }, { status: 500 });
  }
}
