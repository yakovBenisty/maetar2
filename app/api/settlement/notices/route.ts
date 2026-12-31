import { NextRequest, NextResponse } from 'next/server';
import { MongoServerError, ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import { chargeAmount } from '@/lib/charges';
import { computeProjectStatus } from '@/lib/settlement-compute';
import { buildNotices, type NoticeRun } from '@/lib/notices';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** הודעות החיוב המרוכזות של כל המפעילים. הודעה שהוחלפה לא מוצגת; היא נשמרת בהיסטוריה של כל פרויקט. */
export async function GET() {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = await getDb();
  const runs = await db
    .collection('SETTLEMENT_RUNS')
    .find({ notice_id: { $exists: true } }, { projection: { breakdown: 0, paid_audit: 0 } })
    .sort({ _id: 1 })
    .toArray();
  const ids = [...new Set(runs.map((r) => String(r.project_id)))].map((id) => new ObjectId(id));
  const projects = await db.collection('PROJECTS').find({ _id: { $in: ids } }, { projection: { name: 1, budget_year: 1, tabar_section: 1 } }).toArray();
  const byId = new Map(projects.map((p) => [String(p._id), { name: String(p.name ?? ''), budget_year: String(p.budget_year ?? ''), tabar_section: String(p.tabar_section ?? '') }]));
  const notices = buildNotices(runs.map((r) => ({ ...r, _id: String(r._id) }) as unknown as NoticeRun), byId);
  return NextResponse.json({ notices: notices.filter((n) => n.status !== 'replaced') });
}

/**
 * מוציא הודעה אחת למפעיל: שורה ממתינה לכל פרויקט שנבחר ושיתרתו אינה אפס. לפרויקט יש הודעה ממתינה אחת,
 * ולכן ההודעה החדשה מחליפה (רק אחרי אישור) הודעות ממתינות של הפרויקטים, ואת ההודעה המרוכזת הקודמת בשלמותה.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = (await req.json()) as { operator_name?: string; project_ids?: string[]; replace_pending?: boolean };
  const operator = String(body.operator_name ?? '');
  const ids = Array.isArray(body.project_ids) ? [...new Set(body.project_ids.map(String))] : [];
  if (!operator.trim() || ids.length === 0 || !ids.every((id) => ObjectId.isValid(id))) return bad('יש לבחור מפעיל ולפחות פרויקט אחד');

  const db = await getDb();
  const found = await db
    .collection('PROJECTS')
    .countDocuments({ _id: { $in: ids.map((id) => new ObjectId(id)) }, operator_name: operator, status: { $ne: 'locked' } });
  if (found !== ids.length) return bad('אחד הפרויקטים נעול או שאינו שייך למפעיל. רענן את המסך.');

  const col = db.collection('SETTLEMENT_RUNS');
  const own = await col.find({ project_id: { $in: ids }, status: 'pending' }).toArray();
  const noticeIds = [...new Set(own.map((r) => r.notice_id).filter(Boolean))];
  const pending = noticeIds.length
    ? await col.find({ status: 'pending', $or: [{ project_id: { $in: ids } }, { notice_id: { $in: noticeIds } }] }).toArray()
    : own;
  if (pending.length && !body.replace_pending) {
    return NextResponse.json({ ok: false, pending: true, error: 'יש כבר הודעת חיוב שממתינה לפרויקטים האלה' }, { status: 409 });
  }

  const statuses = await Promise.all(ids.map((id) => computeProjectStatus(id)));
  const now = new Date();
  const createdBy = session?.user?.email ?? '';
  const noticeId = String(new ObjectId());
  const audit = (action: string, amount: number) => ({ action, amount, note: '', updated_at: now, updated_by: createdBy });
  const docs = statuses.flatMap(({ project, breakdown }) => {
    const amount = chargeAmount(breakdown.calculatedTotal);
    return amount === null ? [] : [{
      notice_id: noticeId,
      operator_name: operator,
      project_id: project._id,
      breakdown,
      status: 'pending',
      suggested_amount: amount,
      paid_total: 0,
      paid_date: null,
      paid_audit: [audit('issued', amount)],
      created_at: now,
      created_by: createdBy,
    }];
  });
  if (docs.length === 0) return bad('כל הפרויקטים שנבחרו מאוזנים, אין על מה להוציא הודעת חיוב');

  const replacedIds = pending.map((r) => r._id);
  await col.updateMany({ _id: { $in: replacedIds }, status: 'pending' }, { $set: { status: 'replaced', replaced_by: noticeId }, $push: { paid_audit: audit('replaced', 0) } as never });
  try {
    await col.insertMany(docs);
  } catch (e) {
    // הודעה חלקית הייתה מציגה סה"כ שגוי: מבטלים את השורות שנכנסו ומחזירים את ההודעות הקודמות
    await col.deleteMany({ notice_id: noticeId });
    for (const _id of replacedIds) {
      await col.updateOne({ _id, replaced_by: noticeId }, { $set: { status: 'pending' }, $unset: { replaced_by: '' } }).catch(() => undefined);
    }
    if (e instanceof MongoServerError && e.code === 11000) return bad('הודעת חיוב אחרת הוצאה באותו רגע. רענן את המסך.', 409);
    throw e;
  }
  return NextResponse.json({ ok: true, id: noticeId });
}
