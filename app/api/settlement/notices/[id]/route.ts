import { NextRequest, NextResponse } from 'next/server';
import { MongoServerError, ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import { TRANSITIONS, type ChargeStatus } from '@/lib/charges';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/**
 * סוגר או פותח מחדש את כל ההודעה. paid רושם בכל פרויקט את הסכום שלו, בפלוס או במינוס, כמו בהנהלת החשבונות.
 * תשלום בסכום אחר נרשם במסך הפרויקט. שורה שכבר עודכנה שם אינה משתנה כאן.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const body = (await req.json()) as { action?: keyof typeof TRANSITIONS; paid_date?: string; note?: string };
  if (!body.action || !Object.hasOwn(TRANSITIONS, body.action)) return bad('פעולה לא תקינה');
  const paid = body.action === 'paid';
  const paidDate = paid ? new Date(body.paid_date ?? '') : null;
  if (paidDate && Number.isNaN(paidDate.getTime())) return bad('תאריך התשלום לא תקין');

  const db = await getDb();
  const col = db.collection('SETTLEMENT_RUNS');
  const from = TRANSITIONS[body.action];
  const runs = await col.find({ notice_id: id, status: { $in: from } }).toArray();
  if (runs.length === 0) return bad('הסטטוס של הודעת החיוב כבר השתנה. רענן את המסך.', 409);

  const projectIds = runs.map((r) => String(r.project_id));
  const locked = await db.collection('PROJECTS').find({ _id: { $in: projectIds.map((p) => new ObjectId(p)) }, status: 'locked' }, { projection: { name: 1 } }).toArray();
  if (locked.length) return bad(`לא ניתן לעדכן, יש בהודעה פרויקט נעול: ${locked.map((p) => p.name).join(', ')}`);
  const newer = 'יש כבר הודעה אחרת שממתינה לאחד הפרויקטים';
  if (body.action === 'reopen' && (await col.countDocuments({ project_id: { $in: projectIds }, status: 'pending', notice_id: { $ne: id } })) > 0) return bad(newer, 409);

  const status: ChargeStatus = body.action === 'reopen' ? 'pending' : (body.action as ChargeStatus);
  const now = new Date();
  try {
    await col.bulkWrite(runs.map((r) => {
      const amount = paid ? Number(r.suggested_amount) : 0;
      const entry = { action: body.action, amount, note: String(body.note ?? ''), updated_at: now, updated_by: session?.user?.email ?? '' };
      return {
        updateOne: {
          filter: { _id: r._id, status: { $in: from } },
          update: { $set: { status, paid_total: amount, paid_date: paidDate }, $push: { paid_audit: entry } as never },
        },
      };
    }));
  } catch (e) {
    if (e instanceof MongoServerError && e.code === 11000) return bad(newer, 409);
    throw e;
  }
  return NextResponse.json({ ok: true });
}
