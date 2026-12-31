import { NextRequest, NextResponse } from 'next/server';
import type { Document } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole } from '@/lib/settlement-auth';
import { checkWritable, getProjectAccess } from '@/lib/expense-access';
import { FIELDS, headerSignature, type ColumnMap } from '@/lib/expense-columns';
import type { ExpenseNature } from '@/lib/expense-parse';

export type ExpenseKind = 'operator_expense' | 'rashut_expense' | 'reservation' | 'parent_payment';

export interface SavedMapping {
  nature: ExpenseNature;
  columns: ColumnMap;
  category: string;
}

/** זיכרון העמודות שייך לספק, כדי שיחול על כל הפרויקטים שלו; בלי ספק — לפרויקט. */
const ownerOf = (project: Document) => String(project.operator_name || project._id);

/** התאמות עמודות שאושרו בעבר לקובץ עם אותן כותרות. */
export async function GET(req: NextRequest) {
  const session = await auth();
  const q = req.nextUrl.searchParams;
  const db = await getDb();
  const access = await getProjectAccess(db, q.get('project_id') ?? '', getSettlementRole(session), session?.user?.email);
  if ('error' in access) return NextResponse.json({ error: access.error }, { status: access.status });

  const docs = await db
    .collection('UPLOAD_MAPPINGS')
    .find({ owner: ownerOf(access.project), kind: q.get('kind') }, { projection: { signature: 1, nature: 1, columns: 1, category: 1 } })
    .toArray();
  return NextResponse.json({ mappings: docs.map(({ _id, ...m }) => ({ ...m, _id: String(_id) })) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const body = (await req.json()) as { project_id: string; kind: ExpenseKind; nature: ExpenseNature; headers: string[]; columns: ColumnMap; category?: string };
  const fields = FIELDS[body.nature];
  if (!fields || !Array.isArray(body.headers) || !body.columns) {
    return NextResponse.json({ ok: false, error: 'חסרים שדות חובה' }, { status: 400 });
  }
  const db = await getDb();
  const access = await getProjectAccess(db, body.project_id, getSettlementRole(session), session?.user?.email);
  const denied = 'error' in access ? access : checkWritable(access, body.kind);
  if ('error' in access || denied) {
    const e = denied as { error: string; status: number };
    return NextResponse.json({ ok: false, error: e.error }, { status: e.status });
  }

  const headers = body.headers.map(String);
  const columns = Object.fromEntries(
    fields.map((f) => [f.name, body.columns[f.name]]).filter(([, column]) => typeof column === 'string' && headers.includes(column)),
  );
  await db.collection('UPLOAD_MAPPINGS').updateOne(
    { owner: ownerOf(access.project), kind: body.kind, nature: body.nature, signature: headerSignature(headers) },
    { $set: { columns, category: String(body.category ?? '').trim(), updated_at: new Date(), updated_by: session?.user?.email ?? '' } },
    { upsert: true },
  );
  return NextResponse.json({ ok: true });
}
