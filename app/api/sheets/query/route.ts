import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { getDb } from '@/lib/mongo';
import { parseSheetSql, toCell } from '@/lib/sheets-sql';

/**
 * קריאה בלבד עבור הגיליון הראשי (google-sheets/master-sheet.gs): מריץ את שאילתות ה-SELECT
 * שבגיליונות על נתוני המית"ר. קריאת מכונה ללא session; ראו middleware.ts. בלי SHEETS_API_TOKEN
 * הנתיב סגור.
 */
const MAX_QUERIES = 10;
const MAX_ROWS = 50_000;

function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.SHEETS_API_TOKEN;
  if (!expected || expected.length < 24) return false;
  const provided = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  const hash = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(hash(provided), hash(expected));
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { queries?: unknown } | null;
  const queries = body?.queries;
  if (!Array.isArray(queries) || queries.length === 0 || queries.length > MAX_QUERIES || queries.some((q) => typeof q !== 'string')) {
    return NextResponse.json({ ok: false, error: `נדרשות 1 עד ${MAX_QUERIES} שאילתות` }, { status: 400 });
  }

  const results: { columns: string[]; rows: (string | number)[][] }[] = [];
  for (const [i, sql] of (queries as string[]).entries()) {
    let query;
    try {
      query = parseSheetSql(sql);
    } catch (e) {
      return NextResponse.json({ ok: false, error: `שאילתה ${i + 1}: ${(e as Error).message}` }, { status: 400 });
    }
    try {
      const db = await getDb();
      const docs = await db
        .collection(query.collection)
        .find(query.filter, { projection: Object.fromEntries(query.columns.map((c) => [c, 1])), maxTimeMS: 45_000 })
        .limit(MAX_ROWS + 1)
        .toArray();
      // תוצאה חתוכה הייתה נראית בגיליון כמו סכום תקין — עדיף להיכשל.
      if (docs.length > MAX_ROWS) {
        return NextResponse.json({ ok: false, error: `שאילתה ${i + 1}: יותר מ-${MAX_ROWS} שורות` }, { status: 400 });
      }
      results.push({ columns: query.columns, rows: docs.map((d) => query.columns.map((c) => toCell(d[c]))) });
    } catch (e) {
      console.error('[sheets/query]', e);
      return NextResponse.json({ ok: false, error: `שאילתה ${i + 1}: שגיאה בקריאה מהמסד` }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true, results });
}
