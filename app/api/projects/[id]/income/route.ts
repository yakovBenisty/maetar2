import { NextRequest, NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { auth } from '@/auth';
import { getDb } from '@/lib/mongo';
import { getSettlementRole } from '@/lib/settlement-auth';
import { getIncomeBreakdown } from '@/lib/income-matching';
import {
  resolveTopicFiles,
  getInstitutionRows,
  getInvoiceTotalsByTopic,
} from '@/lib/income-detail';
import { buildIncomeMonths } from '@/lib/income-months';
import { getIncomeSourceRows } from '@/lib/income-months-query';

/**
 * הכנסות משרד החינוך לפרויקט: חשבוניות + מקדמות ידניות; כשנבחרו מוסדות — פירוט לפי מוסד
 * מהקבצים המפורטים; ובכל מצב השוואה לפי חודש תחולה בין החשבוניות והידניים (כל המוסדות) לבין הקבצים המפורטים.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const role = getSettlementRole(session);
  if (!role) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const db = await getDb();
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(id) });
  if (!project) return NextResponse.json({ error: 'פרויקט לא נמצא' }, { status: 404 });

  if (role === 'operator' && !(project.operator_emails ?? []).includes(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const noseCodes = (project.noseme_codes ?? []) as string[];
  const mosadCodes = ((project.mosad_codes ?? []) as string[]).map(String);
  const byInstitution = mosadCodes.length > 0;
  const result = await getIncomeBreakdown(noseCodes, project.date_from, project.date_to);

  if (noseCodes.length === 0) {
    return NextResponse.json({ ok: true, ...result, mode: 'all', mosadCodes, months: null, institutionRows: [], unavailableTopics: [] });
  }

  const [nosemeDocs, topicFiles] = await Promise.all([
    db.collection('NOSEME').find({ code: { $in: noseCodes } }, { projection: { code: 1, name: 1 } }).toArray(),
    resolveTopicFiles(db, noseCodes),
  ]);
  const nosemeByCode = new Map(nosemeDocs.map((n) => [String(n.code), n]));

  const months = {
    ...buildIncomeMonths(
      await getIncomeSourceRows(db, topicFiles, project.date_from, project.date_to),
      noseCodes.map(String),
      new Set(topicFiles.filter((t) => t.file && t.hasAmounts).map((t) => t.code)),
    ),
    names: Object.fromEntries(nosemeDocs.map((n) => [String(n.code), n.name ?? ''])),
  };

  let institutionRows: Awaited<ReturnType<typeof getInstitutionRows>> = [];
  let unavailableTopics: { code: string; name: string; file: string | null; generalInvoiceTotal: number }[] = [];
  if (byInstitution) {
    const invoices = await getInvoiceTotalsByTopic(db, noseCodes, project.date_from, project.date_to);
    institutionRows = await getInstitutionRows(db, topicFiles, project.date_from, project.date_to, mosadCodes);
    unavailableTopics = topicFiles
      .filter((t) => !t.institutionLevel)
      .map((t) => ({
        code: t.code,
        name: nosemeByCode.get(t.code)?.name ?? '',
        file: t.file,
        generalInvoiceTotal: invoices.get(t.code) ?? 0,
      }));
  }

  return NextResponse.json({
    ok: true,
    ...result,
    mode: byInstitution ? 'institutions' : 'all',
    mosadCodes,
    months,
    institutionRows,
    unavailableTopics,
  });
}
