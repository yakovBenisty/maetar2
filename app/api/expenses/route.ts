import { NextRequest, NextResponse } from 'next/server';
import { ObjectId, type Document } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole } from '@/lib/settlement-auth';
import {
  GENERAL_DENIED, OPERATOR_KINDS, auditExpenses, checkRemovable, checkWritable, getProjectAccess, isSettled, mayAddGeneral, type AccessError,
} from '@/lib/expense-access';
import { existingKey, findElsewhere } from '@/lib/expense-duplicates';
import type { ExpenseKind } from './mappings/route';
import { buildRowKey, planUpload, sameSupplier, type ExpenseNature, type KeyFields } from '@/lib/expense-parse';

interface IncomingRow extends KeyFields {
  raw?: Record<string, unknown>;
}

const NATURES: ExpenseNature[] = ['salary', 'invoice', 'other'];
const fail = (e: AccessError) => NextResponse.json({ ok: false, error: e.error }, { status: e.status });
const isoDay = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : null);
const str = (v: unknown) => String(v ?? '').trim();

/** שדות השורה כפי שהם נשמרים, אחרי ניקוי. מקור אחד לטעינה ולעריכה. */
function normalizeRow(row: KeyFields): KeyFields & { description: string } {
  const date = str(row.date);
  return {
    nature: NATURES.includes(row.nature) ? row.nature : 'other',
    amount: typeof row.amount === 'number' ? row.amount : null,
    description: str(row.description),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(date).getTime()) ? date : null,
    invoice_number: str(row.invoice_number),
    tax_id: str(row.tax_id),
    tz: str(row.tz),
    salary_month: str(row.salary_month),
  };
}

export async function GET(req: NextRequest) {
  const session = await auth();
  const projectId = req.nextUrl.searchParams.get('project_id');
  const kind = req.nextUrl.searchParams.get('kind') as ExpenseKind | null;
  if (!projectId) return NextResponse.json({ error: 'חסר project_id' }, { status: 400 });

  const db = await getDb();
  const access = await getProjectAccess(db, projectId, getSettlementRole(session), session?.user?.email);
  if ('error' in access) return fail(access);

  const filter: Document = { project_id: projectId };
  if (kind) filter.kind = kind;
  if (access.isOperator) filter.kind = kind ? { $in: OPERATOR_KINDS.filter((k) => k === kind) } : { $in: OPERATOR_KINDS };

  const entries = await db.collection('EXPENSE_ENTRIES').find(filter, { projection: { raw: 0 } }).sort({ uploaded_at: -1, _id: 1 }).toArray();
  return NextResponse.json({
    entries: entries.map((e) => ({ ...e, _id: String(e._id), settled: isSettled(access, e) })),
    canAddGeneral: await mayAddGeneral(db, session?.user?.email),
  });
}

/**
 * טעינת שורות. dry_run מחזיר את אותה תוכנית בדיוק בלי לכתוב — זה מסך הבדיקה שלפני השמירה.
 * strategy: skip = מדלג על מסמכים קיימים; replace = מחליף אותם; replace_file = מחליף קובץ
 * שנטען קודם (replace_batch_id); replace_all = מחליף את כל הקטגוריה.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  const body = (await req.json()) as {
    project_id: string;
    kind: ExpenseKind;
    source: 'file' | 'manual';
    strategy?: 'skip' | 'replace' | 'replace_file' | 'replace_all';
    replace_batch_id?: string;
    category?: string;
    source_file?: string;
    dry_run?: boolean;
    rows: IncomingRow[];
  };
  const { project_id, kind, strategy = 'skip', replace_batch_id, dry_run } = body;
  const category = str(body.category);
  if (!project_id || !kind || !Array.isArray(body.rows) || body.rows.length === 0) {
    return fail({ error: 'חסרים שדות חובה', status: 400 });
  }
  if (strategy === 'replace_all' && !category) return fail({ error: 'להחלפת כל הקטגוריה יש לבחור קטגוריה', status: 400 });
  if (strategy === 'replace_file' && !replace_batch_id) return fail({ error: 'לא נבחר קובץ להחלפה', status: 400 });

  const db = await getDb();
  const access = await getProjectAccess(db, project_id, getSettlementRole(session), session?.user?.email);
  if ('error' in access) return fail(access);
  const denied = checkWritable(access, kind);
  if (denied) return fail(denied);

  const col = db.collection('EXPENSE_ENTRIES');
  const email = session?.user?.email ?? '';
  const rows = body.rows.map(normalizeRow);
  if (rows.some((row) => row.nature === 'other') && !(await mayAddGeneral(db, email))) return fail(GENERAL_DENIED);
  const existing = await col.find({ project_id, kind }, { projection: { raw: 0 } }).toArray();

  // קבוצה שמוחלפת כולה לא נחשבת "קיימת" בבדיקת הכפילויות
  const wholeSet = existing.filter((e) =>
    strategy === 'replace_file' ? e.upload_batch_id === replace_batch_id
    : strategy === 'replace_all' ? (e.category ?? '') === category && e.source !== 'legacy_opening'
    : false);
  if (strategy === 'replace_file' && wholeSet.length === 0) return fail({ error: 'הקובץ להחלפה לא נמצא', status: 404 });
  const kept = existing.filter((e) => !wholeSet.includes(e)).map((e) => ({ entry: e, key: existingKey(e), tax_id: str(e.tax_id) }));

  const plan = planUpload(rows, kept.filter((k) => k.key), strategy === 'replace');
  const elsewhere = await findElsewhere(
    db, project_id, kind, plan.map((x, i) => ({ key: x.key, tax_id: rows[i].tax_id, row: rows[i] })), access.isOperator ? email : null,
  );
  for (const item of plan) {
    const found = elsewhere.get(item.key);
    if (found) item.warning = [item.warning, found].filter(Boolean).join('; ');
  }
  const accepted = rows.map((row, i) => ({ row, i, ...plan[i] })).filter((r) => r.status === 'imported' || r.status === 'replaced');
  const replacedRows = accepted.filter((r) => r.status === 'replaced');
  const toRemove = accepted.length === 0 ? [] : [
    ...wholeSet,
    ...kept.filter((k) => replacedRows.some((r) => r.key === k.key && sameSupplier(k.tax_id, r.row.tax_id))).map((k) => k.entry),
  ];
  const notRemovable = checkRemovable(access, toRemove);
  if (notRemovable) return fail(notRemovable);

  const loadedTotal = accepted.reduce((sum, r) => sum + r.row.amount!, 0);
  const result = { ok: true, summary: plan, loadedTotal, removed: toRemove.length, removedTotal: toRemove.reduce((s, e) => s + (Number(e.amount) || 0), 0) };
  if (dry_run) return NextResponse.json(result);

  const batchId = `UP_${new ObjectId().toHexString()}`;
  const uploadedAt = new Date();
  if (accepted.length > 0) {
    // קודם מוסיפים ורק אז מוחקים את הישן: כישלון באמצע לא מאבד נתונים שכבר נטענו.
    await col.insertMany(accepted.map(({ row, i, key }) => ({
      project_id, kind, category,
      source: body.source === 'manual' ? 'manual' : 'file',
      source_file: str(body.source_file) || null,
      row_key: key,
      ...row,
      date: row.date ? new Date(row.date) : null,
      raw: body.rows[i].raw ?? {},
      uploaded_by: email,
      uploaded_at: uploadedAt,
      upload_batch_id: batchId,
    })));
    if (toRemove.length > 0) {
      await auditExpenses(db, 'replace', project_id, toRemove, email);
      await col.deleteMany({ _id: { $in: toRemove.map((e) => e._id) } });
    }
  }
  return NextResponse.json({ ...result, batchId });
}

/** תיקון שורה קיימת. */
export async function PATCH(req: NextRequest) {
  const session = await auth();
  const body = (await req.json()) as { id: string; category?: string } & Partial<KeyFields>;
  if (!body.id || !ObjectId.isValid(body.id)) return fail({ error: 'חסר מזהה', status: 400 });

  const db = await getDb();
  const col = db.collection('EXPENSE_ENTRIES');
  const entry = await col.findOne({ _id: new ObjectId(body.id) });
  if (!entry) return fail({ error: 'השורה לא נמצאה', status: 404 });
  const access = await getProjectAccess(db, entry.project_id, getSettlementRole(session), session?.user?.email);
  if ('error' in access) return fail(access);
  const denied = checkWritable(access, entry.kind) ?? checkRemovable(access, [entry]);
  if (denied) return fail(denied);

  const { id: _id, category, ...changes } = body;
  const row = normalizeRow({ ...(entry as unknown as KeyFields), date: isoDay(entry.date), ...changes, nature: entry.nature });
  // יתרת פתיחה היא סכום מרוכז בלי מזהה מסמך
  const { key, error } = entry.source === 'legacy_opening' && row.amount !== null ? { key: entry.row_key, error: undefined } : buildRowKey(row);
  if (error) return fail({ error, status: 400 });
  if (row.nature === 'other' && !(await mayAddGeneral(db, session?.user?.email))) return fail(GENERAL_DENIED);
  // שורות נוספות של אותו מסמך מותרות; אסור רק להפוך שורה למסמך אחר שכבר קיים
  if (key !== existingKey(entry) && entry.source !== 'legacy_opening') {
    const others = await col.find({ project_id: entry.project_id, kind: entry.kind, _id: { $ne: entry._id } }, { projection: { raw: 0 } }).toArray();
    if (others.some((o) => existingKey(o) === key && sameSupplier(str(o.tax_id), row.tax_id))) {
      return fail({ error: 'כבר קיים מסמך עם אותו מזהה. השורה לא שונתה.', status: 409 });
    }
  }

  const after = {
    ...row,
    date: row.date ? new Date(row.date) : null,
    row_key: key,
    ...(category !== undefined ? { category: str(category) } : {}),
  };
  await auditExpenses(db, 'edit_row', entry.project_id, [entry], session?.user?.email ?? '', after);
  await col.updateOne({ _id: entry._id }, { $set: { ...after, edited_by: session?.user?.email ?? '', edited_at: new Date() } });
  return NextResponse.json({ ok: true });
}

/** מחיקת שורה (id) או קובץ שלם (project_id + batch). */
export async function DELETE(req: NextRequest) {
  const session = await auth();
  const q = req.nextUrl.searchParams;
  const id = q.get('id');
  const batch = q.get('batch');
  const projectId = q.get('project_id');
  if (!(id && ObjectId.isValid(id)) && !(batch && projectId)) return fail({ error: 'חסר מזהה', status: 400 });

  const db = await getDb();
  const col = db.collection('EXPENSE_ENTRIES');
  const entries = await col.find(id ? { _id: new ObjectId(id) } : { project_id: projectId, upload_batch_id: batch }).toArray();
  if (entries.length === 0) return fail({ error: 'לא נמצאו שורות למחיקה', status: 404 });

  const access = await getProjectAccess(db, entries[0].project_id, getSettlementRole(session), session?.user?.email);
  if ('error' in access) return fail(access);
  const denied = checkWritable(access, entries[0].kind) ?? checkRemovable(access, entries);
  if (denied) return fail(denied);

  await auditExpenses(db, id ? 'delete_row' : 'delete_file', entries[0].project_id, entries, session?.user?.email ?? '');
  const result = await col.deleteMany({ _id: { $in: entries.map((e) => e._id) } });
  return NextResponse.json({ ok: true, deleted: result.deletedCount });
}
