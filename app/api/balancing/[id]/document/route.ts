import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/mongo';
import { BALANCING_COLLECTION, readDocument, type BalancingRow } from '@/lib/balancing';

/** The explanation document of a balancing row (deleted rows too, for the record). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) return NextResponse.json({ ok: false, error: 'מזהה לא תקין' }, { status: 400 });
    const db = await getDb();
    const row = await db.collection(BALANCING_COLLECTION).findOne({ _id: new ObjectId(id) }) as unknown as BalancingRow | null;
    if (!row?.document) return NextResponse.json({ ok: false, error: 'מסמך לא נמצא' }, { status: 404 });
    const buffer = await readDocument(db, row.document.file_id);
    // Only PDF and plain images open in the browser; anything else (e.g. HTML) downloads, so an
    // uploaded file can never run as a page of this site.
    const inline = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(row.document.content_type);
    const ascii = row.document.filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': inline ? row.document.content_type : 'application/octet-stream',
        'Content-Length': String(buffer.length),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.document.filename)}`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'שגיאת שרת' }, { status: 500 });
  }
}
