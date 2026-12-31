import { NextRequest, NextResponse } from 'next/server';
import { ObjectId, type Db } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import { accessChanges, parseOperator } from '@/lib/operators';

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

async function managerEmail(): Promise<string | null> {
  const session = await auth();
  return canManageSettlement(getSettlementRole(session)) ? session?.user?.email ?? '' : null;
}

const allUserEmails = async (db: Db) =>
  (await db.collection('USERS').find({}, { projection: { email: 1 } }).toArray()).map((u) => String(u.email));

export async function GET() {
  if ((await managerEmail()) === null) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = await getDb();
  const [operators, projects, userEmails] = await Promise.all([
    db.collection('OPERATORS').find({}).sort({ name: 1 }).toArray(),
    db.collection('PROJECTS').find({ operator_name: { $nin: ['', null] } }, { projection: { operator_name: 1, operator_emails: 1 } }).toArray(),
    allUserEmails(db),
  ]);
  const registered = new Set(userEmails);
  const describe = (name: string, emails: string[]) => ({
    projects: projects.filter((p) => p.operator_name === name).length,
    unregistered: emails.filter((e) => !registered.has(e)),
  });
  const known = new Set(operators.map((o) => o.name));
  // מפעילים שהגיעו עם ייבוא פרויקטים ואין להם רשומה: מוצגים כדי שאפשר יהיה לערוך אותם
  const unlisted = [...new Set(projects.map((p) => String(p.operator_name)))].filter((n) => !known.has(n)).map((name) => {
    const emails = [...new Set(projects.filter((p) => p.operator_name === name).flatMap((p) => p.operator_emails ?? []))] as string[];
    return { name, emails, ...describe(name, emails) };
  });
  return NextResponse.json({
    operators: operators.map((o) => ({ ...o, _id: String(o._id), ...describe(o.name, o.emails ?? []) })),
    unlisted,
  });
}

/**
 * הוספה (בלי _id ובלי previous_name) או עריכה. עריכה מעדכנת את השם והמיילים בכל הפרויקטים של
 * המפעיל, כולל נעולים. previous_name משמש למפעיל שמופיע בפרויקטים ואין לו רשומה.
 * dry_run מחזיר כמה פרויקטים ישתנו ומי יקבל או יאבד גישה, בלי לכתוב.
 */
export async function POST(req: NextRequest) {
  const email = await managerEmail();
  if (email === null) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = (await req.json()) as Record<string, unknown>;
  const db = await getDb();
  const col = db.collection('OPERATORS');
  const fields = parseOperator(body, await allUserEmails(db));
  if ('error' in fields) return bad(fields.error);

  const id = typeof body._id === 'string' ? body._id : '';
  if (id && !ObjectId.isValid(id)) return bad('המפעיל לא נמצא', 404);
  const existing = id ? await col.findOne({ _id: new ObjectId(id) }) : null;
  if (id && !existing) return bad('המפעיל לא נמצא', 404);
  const previousName = existing ? String(existing.name) : typeof body.previous_name === 'string' ? body.previous_name : '';

  const sameName = await col.findOne({ name: fields.name, ...(existing ? { _id: { $ne: existing._id } } : {}) });
  if (sameName) return bad('כבר קיים מפעיל בשם הזה', 409);
  if (fields.name !== previousName && (await db.collection('PROJECTS').countDocuments({ operator_name: fields.name })) > 0) {
    return bad('השם הזה כבר מופיע בפרויקטים. ערוך את המפעיל הקיים במסך "מפעילים".', 409);
  }

  const projects = previousName
    ? await db.collection<{ operator_emails?: string[] }>('PROJECTS').find({ operator_name: previousName }, { projection: { operator_emails: 1 } }).toArray()
    : [];
  const impact = { projects: projects.length, ...accessChanges(projects, fields.emails) };
  if (body.dry_run) return NextResponse.json({ ok: true, ...impact });

  // הפרויקטים קודם: הסרת גישה נכנסת לתוקף גם אם השלבים הבאים ייכשלו
  if (previousName) {
    await db.collection('PROJECTS').updateMany(
      { operator_name: previousName },
      { $set: { operator_name: fields.name, operator_emails: fields.emails, updated_at: new Date() } },
    );
    // זיכרון עמודות הקבצים רשום על שם הספק
    if (previousName !== fields.name) await db.collection('UPLOAD_MAPPINGS').updateMany({ owner: previousName }, { $set: { owner: fields.name } });
  }
  const stamp = { updated_at: new Date(), updated_by: email };
  if (existing) {
    await col.updateOne({ _id: existing._id }, { $set: { ...fields, ...stamp } });
    return NextResponse.json({ ok: true, id, ...impact });
  }
  const result = await col.insertOne({ ...fields, ...stamp, created_at: new Date() });
  return NextResponse.json({ ok: true, id: String(result.insertedId), ...impact });
}

export async function DELETE(req: NextRequest) {
  if ((await managerEmail()) === null) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const db = await getDb();
  const operator = ObjectId.isValid(id) ? await db.collection('OPERATORS').findOne({ _id: new ObjectId(id) }) : null;
  if (!operator) return bad('המפעיל לא נמצא', 404);
  if ((await db.collection('PROJECTS').countDocuments({ operator_name: operator.name })) > 0) return bad('לא ניתן למחוק מפעיל שיש לו פרויקטים');
  await db.collection('OPERATORS').deleteOne({ _id: operator._id });
  return NextResponse.json({ ok: true });
}
