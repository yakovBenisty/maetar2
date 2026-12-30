import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole, canManageSettlement } from '@/lib/settlement-auth';
import type { ExpenseKind } from './mappings/route';
import { planUpload, type ExpenseNature } from '@/lib/expense-parse';

interface IncomingRow {
  nature: ExpenseNature;
  date: string | null;
  amount: number | null;
  description: string;
  // nature=invoice
  invoice_number?: string;
  tax_id?: string;
  // nature=salary
  tz?: string;
  salary_month?: string;
  raw: Record<string, unknown>;
}

async function assertProjectWritable(
  db: Awaited<ReturnType<typeof getDb>>,
  projectId: string,
  kind: ExpenseKind,
  role: ReturnType<typeof getSettlementRole>,
  userEmail?: string | null
): Promise<{ error: string; status: number } | null> {
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(projectId) });
  if (!project) return { error: 'פרויקט לא נמצא', status: 404 };
  if (project.status === 'locked') return { error: 'הפרויקט נעול — לא ניתן לטעון נתונים חדשים', status: 400 };

  if (role === 'operator') {
    if (kind !== 'operator_expense') return { error: 'מפעיל יכול לטעון רק הוצאות מפעיל', status: 403 };
    if (!userEmail || !(project.operator_emails ?? []).includes(userEmail)) {
      return { error: 'אין הרשאה לפרויקט זה', status: 403 };
    }
  } else if (!canManageSettlement(role)) {
    return { error: 'Forbidden', status: 403 };
  }

  return null;
}

export async function GET(req: NextRequest) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const projectId = req.nextUrl.searchParams.get('project_id');
  const kind = req.nextUrl.searchParams.get('kind') as ExpenseKind | null;
  if (!projectId) return NextResponse.json({ error: 'חסר project_id' }, { status: 400 });

  const db = await getDb();

  if (role === 'operator') {
    const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(projectId) }, { projection: { operator_emails: 1 } });
    if (!project || !(project.operator_emails ?? []).includes(session?.user?.email)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  const filter: Record<string, unknown> = { project_id: projectId };
  if (kind) filter.kind = kind;

  const entries = await db
    .collection('EXPENSE_ENTRIES')
    .find(filter)
    .sort({ uploaded_at: -1 })
    .toArray();

  return NextResponse.json({ entries: entries.map((e) => ({ ...e, _id: String(e._id) })) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json() as {
    project_id: string;
    kind: ExpenseKind;
    source: 'file' | 'manual';
    /** replace_all = מחליף את כל מה שנטען בקטגוריה, כמו הדבקה מחדש של לשונית בגיליון */
    strategy?: 'skip' | 'replace' | 'replace_all';
    category?: string;
    mapping_id?: string;
    mapping_label?: string;
    source_file?: string;
    rows: IncomingRow[];
  };

  const { project_id, kind, source, strategy, mapping_id, mapping_label, source_file, rows } = body;
  const category = (body.category ?? '').trim();
  if (!project_id || !kind || !rows?.length) {
    return NextResponse.json({ ok: false, error: 'חסרים שדות חובה' }, { status: 400 });
  }
  if (strategy === 'replace_all' && !category) {
    return NextResponse.json({ ok: false, error: 'להחלפת כל הקטגוריה יש לבחור קטגוריה' }, { status: 400 });
  }

  const db = await getDb();
  const guardError = await assertProjectWritable(db, project_id, kind, role, session?.user?.email);
  if (guardError) return NextResponse.json({ ok: false, error: guardError.error }, { status: guardError.status });

  const uploadBatchId = `UP_${Date.now()}`;
  const uploadedAt = new Date();
  const col = db.collection('EXPENSE_ENTRIES');

  const allKeys = planUpload(rows, new Set(), false).filter((x) => x.key).map((x) => x.key);
  const previous =
    strategy === 'replace_all'
      ? []
      : await col.find({ project_id, kind, row_key: { $in: allKeys } }, { projection: { row_key: 1 } }).toArray();
  const summary = planUpload(rows, new Set(previous.map((d) => String(d.row_key))), strategy === 'replace');

  const docs = rows.flatMap((row, i) => {
    const { key, status } = summary[i];
    if (status !== 'imported' && status !== 'replaced') return [];
    return [{
      project_id,
      kind,
      category,
      source,
      mapping_id: mapping_id ?? null,
      mapping_label: mapping_label ?? null,
      source_file: source_file ?? null,
      row_key: key,
      nature: row.nature,
      date: row.date ? new Date(row.date) : null,
      amount: Number(row.amount),
      description: row.description ?? '',
      invoice_number: row.invoice_number ?? '',
      tax_id: row.tax_id ?? '',
      tz: row.tz ?? '',
      salary_month: row.salary_month ?? '',
      raw: row.raw ?? {},
      uploaded_by: session?.user?.email ?? '',
      uploaded_at: uploadedAt,
      upload_batch_id: uploadBatchId,
    }];
  });

  // קודם מוסיפים ורק אז מוחקים את הישן: כישלון באמצע לא מאבד נתונים שכבר נטענו.
  if (docs.length > 0) await col.insertMany(docs);
  let removed = 0;
  if (docs.length > 0 && strategy === 'replace_all') {
    const res = await col.deleteMany({ project_id, kind, category, source: { $ne: 'legacy_opening' }, upload_batch_id: { $ne: uploadBatchId } });
    removed = res.deletedCount;
  } else if (strategy === 'replace' && previous.length > 0) {
    const res = await col.deleteMany({ _id: { $in: previous.map((d) => d._id) } });
    removed = res.deletedCount;
  }
  const loadedTotal = docs.reduce((sum, d) => sum + d.amount, 0);

  return NextResponse.json({ ok: true, batchId: uploadBatchId, summary, removed, loadedTotal });
}

export async function DELETE(req: NextRequest) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!canManageSettlement(role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ ok: false, error: 'חסר מזהה' }, { status: 400 });

  const db = await getDb();
  const entry = await db.collection('EXPENSE_ENTRIES').findOne({ _id: new ObjectId(id) }, { projection: { project_id: 1 } });
  if (entry) {
    const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(entry.project_id) }, { projection: { status: 1 } });
    if (project?.status === 'locked') {
      return NextResponse.json({ ok: false, error: 'הפרויקט נעול — לא ניתן למחוק' }, { status: 400 });
    }
  }

  const result = await db.collection('EXPENSE_ENTRIES').deleteOne({ _id: new ObjectId(id) });
  return NextResponse.json({ ok: true, deleted: result.deletedCount });
}
