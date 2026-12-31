import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { canManageSettlement, getSettlementRole } from '@/lib/settlement-auth';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v).getTime());

/**
 * פותח פרויקט חדש וריק עם ההגדרות של פרויקט קיים. הוצאות, תשלומים, הודעות חיוב וקובצי דיווח
 * לא מועתקים, והפרויקט המקורי לא משתנה.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const body = (await req.json()) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  const budgetYear = String(body.budget_year ?? '').trim();
  const { date_from: from, date_to: to } = body;
  if (!name || !budgetYear || !isDay(from) || !isDay(to)) return bad('יש למלא שם, שנת תקציב ותאריכים');
  if (from > to) return bad('תאריך הסיום מוקדם מתאריך ההתחלה');

  const db = await getDb();
  const projects = db.collection('PROJECTS');
  const source = ObjectId.isValid(id) ? await projects.findOne({ _id: new ObjectId(id) }) : null;
  if (!source) return bad('פרויקט לא נמצא', 404);
  if (await projects.findOne({ name, budget_year: budgetYear })) return bad(`כבר קיים פרויקט בשם "${name}" לשנת ${budgetYear}`, 409);

  const [operator, lastParams] = await Promise.all([
    source.operator_name ? db.collection('OPERATORS').findOne({ name: source.operator_name }, { projection: { emails: 1 } }) : null,
    db.collection('PROJECT_PARAMS').find({ project_id: id }).sort({ effective_from: -1, created_at: -1 }).limit(1).next(),
  ]);
  const now = new Date();
  const start = new Date(from);
  const { insertedId } = await projects.insertOne({
    name,
    budget_year: budgetYear,
    model: source.model,
    operator_name: source.operator_name ?? '',
    operator_emails: operator ? operator.emails ?? [] : source.operator_emails ?? [],
    tabar_section: source.tabar_section ?? '',
    noseme_codes: source.noseme_codes ?? [],
    mosad_codes: source.mosad_codes ?? [],
    date_from: start,
    date_to: new Date(to),
    status: 'open',
    copied_from: id,
    created_at: now,
    updated_at: now,
  });

  if (lastParams) {
    const { _id, project_id: _p, created_at: _c, created_by: _b, edited_at: _ea, edited_by: _eb, rashut_split_type, rashut_split_value, ...rates } = lastParams;
    await db.collection('PROJECT_PARAMS').insertOne({
      ...rates,
      // חלק רשות בסכום קבוע הוא כסף של השנה הקודמת, ולכן רק אחוז עובר
      ...(rashut_split_type === 'percentage' ? { rashut_split_type, rashut_split_value } : {}),
      project_id: String(insertedId),
      // פרמטרים עתידיים אינם פעילים, ולכן פרויקט שנפתח מראש היה מחושב בינתיים בלי תקורה
      effective_from: start < now ? start : now,
      created_at: now,
      created_by: session?.user?.email ?? '',
    });
  }
  return NextResponse.json({ ok: true, id: String(insertedId) });
}
