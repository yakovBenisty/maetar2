import { NextRequest, NextResponse } from 'next/server';
import { MongoServerError, ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import { chargeAmount, type ChargeStatus } from '@/lib/charges';
import { computeProjectStatus } from '@/lib/settlement-compute';
import type { SettlementBreakdown } from '@/lib/settlement';

export interface SettlementRunDoc {
  _id?: ObjectId;
  project_id: string;
  breakdown: SettlementBreakdown;
  status: ChargeStatus;
  suggested_amount: number;
  paid_total: number;
  paid_date: Date | null;
  paid_audit: { action: string; amount: number; note: string; updated_at: Date; updated_by: string }[];
  created_at: Date;
  created_by: string;
}

async function assertCanViewProject(
  db: Awaited<ReturnType<typeof getDb>>,
  projectId: string,
  role: ReturnType<typeof getSettlementRole>,
  userEmail?: string | null
): Promise<boolean> {
  if (role !== 'operator') return true;
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(projectId) }, { projection: { operator_emails: 1 } });
  return !!project && (project.operator_emails ?? []).includes(userEmail);
}

export async function GET(req: NextRequest) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const projectId = req.nextUrl.searchParams.get('project_id');
  if (!projectId) return NextResponse.json({ error: 'חסר project_id' }, { status: 400 });

  const db = await getDb();
  if (!(await assertCanViewProject(db, projectId, role, session?.user?.email))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const runs = await db
    .collection('SETTLEMENT_RUNS')
    .find({ project_id: projectId })
    .sort({ created_at: -1 })
    .toArray();

  return NextResponse.json({ runs: runs.map((r) => ({ ...r, _id: String(r._id) })) });
}

/**
 * מוציא הודעת חיוב: snapshot של החישוב עם סכום מוצע, בסטטוס ממתין. רק מנהל תוכנית.
 * לכל פרויקט הודעה ממתינה אחת: הודעה שנייה הייתה כוללת שוב את אותו סכום.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!canManageSettlement(role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json() as { project_id: string; replace_pending?: boolean };
  if (!body.project_id) return NextResponse.json({ ok: false, error: 'חסר project_id' }, { status: 400 });

  const db = await getDb();
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(body.project_id) }, { projection: { status: 1 } });
  if (!project) return NextResponse.json({ ok: false, error: 'פרויקט לא נמצא' }, { status: 404 });
  if (project.status === 'locked') {
    return NextResponse.json({ ok: false, error: 'הפרויקט נעול — לא ניתן להפיק דוח חדש' }, { status: 400 });
  }

  const col = db.collection('SETTLEMENT_RUNS');
  const pending = await col.findOne({ project_id: body.project_id, status: 'pending' });
  if (pending?.notice_id) {
    return NextResponse.json({ ok: false, error: 'הפרויקט כלול בהודעת חיוב מרוכזת שממתינה. החלפה שלו לבד תשנה את הסה"כ, ולכן יש להוציא אותה מחדש במסך "הודעות חיוב למפעיל".' }, { status: 409 });
  }
  if (pending && !body.replace_pending) {
    return NextResponse.json({ ok: false, pending: true, error: `כבר יש הודעת חיוב שממתינה בסך ${pending.suggested_amount}` }, { status: 409 });
  }

  const { breakdown } = await computeProjectStatus(body.project_id);
  const amount = chargeAmount(breakdown.calculatedTotal);
  if (amount === null) return NextResponse.json({ ok: false, error: 'היתרה בפרויקט מאוזנת, אין על מה להוציא הודעת חיוב' }, { status: 400 });

  const now = new Date();
  const createdBy = session?.user?.email ?? '';
  const audit = (action: string, value: number) => ({ action, amount: value, note: '', updated_at: now, updated_by: createdBy });
  if (pending) {
    await col.updateOne({ _id: pending._id, status: 'pending' }, { $set: { status: 'replaced' }, $push: { paid_audit: audit('replaced', 0) } as never });
  }
  const doc: SettlementRunDoc = {
    project_id: body.project_id,
    breakdown,
    status: 'pending',
    suggested_amount: amount,
    paid_total: 0,
    paid_date: null,
    paid_audit: [audit('issued', amount)],
    created_at: now,
    created_by: createdBy,
  };
  try {
    const result = await col.insertOne(doc);
    return NextResponse.json({ ok: true, id: String(result.insertedId) });
  } catch (e) {
    if (e instanceof MongoServerError && e.code === 11000) {
      return NextResponse.json({ ok: false, pending: true, error: 'הודעת חיוב אחרת הוצאה באותו רגע. רענן את המסך.' }, { status: 409 });
    }
    throw e;
  }
}
