import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/mongo';
import {
  BALANCING_COLLECTION, round2, saveDocument, topicTotals, validateBalancingTotal, type BalancingRow,
} from '@/lib/balancing';
import { currentUser, readBalancingForm } from '@/lib/balancing-request';

async function loadRow(id: string) {
  if (!ObjectId.isValid(id)) return null;
  const db = await getDb();
  const row = await db.collection(BALANCING_COLLECTION).findOne({ _id: new ObjectId(id), deleted_at: null }) as unknown as BalancingRow | null;
  return row ? { db, row } : null;
}

function snapshot(row: BalancingRow): Record<string, unknown> {
  return {
    סמל_מוסד: row['סמל_מוסד'],
    שם_מוסד: row['שם_מוסד'],
    סכום: row['סכום'],
    seif_override: row.seif_override,
    reason: row.reason,
    document: { file_id: row.document.file_id, filename: row.document.filename },
  };
}

/** PUT multipart: mosad_code, mosad_name, amount, seif_override, reason, and optionally a new file. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 });
    const { id } = await params;
    const found = await loadRow(id);
    if (!found) return NextResponse.json({ ok: false, error: 'שורת איזון לא נמצאה' }, { status: 404 });
    const { db, row } = found;

    const { input, error } = readBalancingForm(await req.formData());
    if (!input) return NextResponse.json({ ok: false, error }, { status: 400 });

    const totals = await topicTotals(db, row.calc_month, String(row['קוד_נושא']), row['חודש_תחולה']);
    const others = totals.rows.filter((r) => String(r._id) !== id);
    if (others.some((r) => String(r['סמל_מוסד']) === input.mosadCode)) {
      return NextResponse.json({ ok: false, error: 'כבר קיימת שורת איזון אחרת למוסד הזה בנושא ובחודש התחולה' }, { status: 409 });
    }
    const newTotal = round2(others.reduce((s, r) => s + Number(r['סכום']), 0) + input.amount);
    const capError = validateBalancingTotal(totals.invoice, totals.base, totals.yadani, newTotal);
    if (capError) return NextResponse.json({ ok: false, error: capError }, { status: 400 });

    const document = input.file ? await saveDocument(db, input.file, user) : row.document;
    const now = new Date();
    await db.collection(BALANCING_COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          סמל_מוסד: input.mosadCode,
          שם_מוסד: input.mosadName,
          סכום: input.amount,
          seif_override: input.seifOverride,
          reason: input.reason,
          document,
          updated_at: now,
          updated_by: user,
        },
        $push: { history: { at: now, by: user, action: 'update', before: snapshot(row) } },
      } as never
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'שגיאת שרת' }, { status: 500 });
  }
}

/** DELETE: the row leaves the command but is kept, with its document, for the record. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ ok: false, error: 'נדרשת התחברות' }, { status: 401 });
    const { id } = await params;
    const found = await loadRow(id);
    if (!found) return NextResponse.json({ ok: false, error: 'שורת איזון לא נמצאה' }, { status: 404 });
    const now = new Date();
    await found.db.collection(BALANCING_COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      {
        $set: { deleted_at: now, deleted_by: user },
        $push: { history: { at: now, by: user, action: 'delete', before: snapshot(found.row) } },
      } as never
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'שגיאת שרת' }, { status: 500 });
  }
}
