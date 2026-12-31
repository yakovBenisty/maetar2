import { NextRequest, NextResponse } from 'next/server';
import { MongoServerError, ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import { isValidPayment, TRANSITIONS, type ChargeStatus } from '@/lib/charges';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/**
 * עדכון הודעת חיוב: paid (עם סכום ותאריך), not_paid, או reopen לביטול אישור שניתן בטעות.
 * רשומות מלפני הודעות החיוב (בלי status) נשארות עם עדכון הסכום בלבד. כל שינוי נרשם ב-paid_audit.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  if (!ObjectId.isValid(id)) return bad('הודעת החיוב לא נמצאה', 404);
  const body = (await req.json()) as { action?: keyof typeof TRANSITIONS; paid_total?: number; paid_date?: string; note?: string };

  const db = await getDb();
  const col = db.collection('SETTLEMENT_RUNS');
  const run = await col.findOne({ _id: new ObjectId(id) });
  if (!run) return bad('הודעת החיוב לא נמצאה', 404);
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(run.project_id) }, { projection: { status: 1 } });
  if (project?.status === 'locked') return bad('הפרויקט נעול — לא ניתן לעדכן תשלום');

  const isOld = !run.status;
  if (run.source === 'legacy_import' || (isOld && body.action) || (!isOld && !(body.action && body.action in TRANSITIONS))) return bad('פעולה לא תקינה');

  const setsAmount = isOld || body.action === 'paid';
  const amount = setsAmount ? Number(body.paid_total) : 0;
  if (isOld && (body.paid_total == null || !Number.isFinite(amount) || amount < 0)) return bad('סכום שולם לא תקין');
  if (!isOld && setsAmount && (body.paid_total == null || !isValidPayment(run.suggested_amount, amount))) {
    return bad(run.suggested_amount < 0 ? 'בהודעת חיוב במינוס יש לרשום סכום במינוס' : 'סכום שולם לא תקין');
  }
  const paidDate = body.action === 'paid' ? new Date(body.paid_date ?? '') : null;
  if (paidDate && Number.isNaN(paidDate.getTime())) return bad('תאריך התשלום לא תקין');

  const status: ChargeStatus | undefined = isOld ? undefined : body.action === 'reopen' ? 'pending' : (body.action as ChargeStatus);
  const entry = { action: body.action ?? 'update', amount, note: String(body.note ?? ''), updated_at: new Date(), updated_by: session?.user?.email ?? '' };
  try {
    // התנאי על הסטטוס הנוכחי מונע אישור כפול של אותה הודעה משני מסכים
    const result = await col.updateOne(
      { _id: run._id, ...(isOld ? { status: { $exists: false } } : { status: { $in: TRANSITIONS[body.action!] } }) },
      { $set: { paid_total: amount, ...(status ? { status, paid_date: paidDate } : {}) }, $push: { paid_audit: entry } as never },
    );
    if (result.matchedCount === 0) return bad('הסטטוס של הודעת החיוב כבר השתנה. רענן את המסך.', 409);
  } catch (e) {
    if (e instanceof MongoServerError && e.code === 11000) return bad('יש כבר הודעת חיוב אחרת שממתינה לתשלום בפרויקט', 409);
    throw e;
  }
  return NextResponse.json({ ok: true });
}
