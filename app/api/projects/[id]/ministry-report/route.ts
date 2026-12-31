import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { canManageSettlement, getSettlementRole } from '@/lib/settlement-auth';
import { MAX_REPORT_ROWS, REPORT_FIELD_NAMES, type ReportRow } from '@/lib/ministry-report';

const COLLECTION = 'MINISTRY_REPORTS';
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
type Context = { params: Promise<{ id: string }> };

/** מנהלים בלבד. הקובץ נשמר למידע ואינו נקרא על ידי שום חישוב. */
async function open(id: string, write: boolean) {
  const session = await auth();
  if (!canManageSettlement(getSettlementRole(session))) return { error: bad('אין הרשאה', 403) };
  const db = await getDb();
  const project = ObjectId.isValid(id) ? await db.collection('PROJECTS').findOne({ _id: new ObjectId(id) }, { projection: { status: 1 } }) : null;
  if (!project) return { error: bad('פרויקט לא נמצא', 404) };
  if (write && project.status === 'locked') return { error: bad('הפרויקט נעול — לא ניתן לשנות נתונים') };
  return { col: db.collection(COLLECTION), email: session?.user?.email ?? '' };
}

export async function GET(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  const { error, col } = await open(id, false);
  if (error) return error;
  const files = await col.find({ project_id: id }).sort({ uploaded_at: -1 }).toArray();
  return NextResponse.json({ ok: true, files: files.map((f) => ({ ...f, _id: String(f._id) })) });
}

export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const { error, col, email } = await open(id, true);
  if (error) return error;
  const body = (await req.json()) as { file_name?: string; rows?: Partial<ReportRow>[]; replace_id?: string };
  if (!Array.isArray(body.rows) || body.rows.length === 0) return bad('לא נמצאו שורות בקובץ');
  if (body.rows.length > MAX_REPORT_ROWS) return bad(`הקובץ גדול מדי: עד ${MAX_REPORT_ROWS} שורות`);
  if (body.replace_id && !ObjectId.isValid(body.replace_id)) return bad('הקובץ להחלפה לא נמצא', 404);

  const rows = body.rows.map((r) => Object.fromEntries(REPORT_FIELD_NAMES.map((f) => [f, String(r?.[f] ?? '').slice(0, 1000)])));
  const doc = { project_id: id, file_name: String(body.file_name ?? 'קובץ').slice(0, 200), rows, uploaded_by: email, uploaded_at: new Date() };
  if (body.replace_id) {
    const result = await col.replaceOne({ _id: new ObjectId(body.replace_id), project_id: id }, doc);
    if (result.matchedCount === 0) return bad('הקובץ להחלפה לא נמצא', 404);
  } else {
    await col.insertOne(doc);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const { id } = await params;
  const { error, col } = await open(id, true);
  if (error) return error;
  const file = req.nextUrl.searchParams.get('file') ?? '';
  const result = ObjectId.isValid(file) ? await col.deleteOne({ _id: new ObjectId(file), project_id: id }) : { deletedCount: 0 };
  return result.deletedCount ? NextResponse.json({ ok: true }) : bad('הקובץ לא נמצא', 404);
}
