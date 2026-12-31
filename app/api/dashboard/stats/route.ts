import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongo';
import { CONFIG } from '@/config';
import { INVOICE_AMOUNT } from '@/lib/income-detail';
import { yyyymmExprFromField } from '@/lib/report-date-utils';
import { lastTwelveMonths, type InvoiceMonth } from '@/lib/dashboard';

type Db = Awaited<ReturnType<typeof getDb>>;

/** סכום החשבוניות לפי חודש חישוב, ל-12 החודשים שמסתיימים בחודש האחרון שנקלטו בו כספים. */
async function getInvoiceMonths(db: Db): Promise<InvoiceMonth[]> {
  const rows = await db
    .collection('CHESHBONIT')
    .aggregate([
      { $project: { ym: yyyymmExprFromField('חודש_חישוב'), amount: INVOICE_AMOUNT } },
      { $match: { ym: { $ne: null } } },
      { $group: { _id: '$ym', total: { $sum: '$amount' }, paidRows: { $sum: { $cond: [{ $ne: ['$amount', 0] }, 1, 0] } } } },
    ])
    .toArray();
  return lastTwelveMonths(rows.map((r) => ({ ym: Number(r._id), total: r.total, paidRows: r.paidRows })));
}

async function getLastRun(db: Db) {
  const [run] = await db.collection('runs').find({}).sort({ started_at: -1 }).limit(1).toArray();
  if (!run) return null;
  const calc = run.calc_month ?? run.calculation_month;
  return {
    runId: String(run.run_id),
    calcMonth: calc instanceof Date ? calc.getUTCFullYear() * 100 + calc.getUTCMonth() + 1 : null,
    commands: run.commands ?? run.summary?.commands ?? 0,
    total: run.total ?? run.summary?.total ?? 0,
    errors: run.errors ?? run.errors_count ?? 0,
    startedAt: run.started_at ?? null,
  };
}

/** כרטיס שנכשל לא מפיל את שאר הדשבורד */
async function orError<T>(name: string, value: Promise<T>): Promise<T | { error: true }> {
  try {
    return await value;
  } catch (e) {
    console.error(`[dashboard/stats] ${name}:`, e instanceof Error ? e.message : e);
    return { error: true };
  }
}

export async function GET() {
  try {
    const db = await getDb();

    const collectionNames = Object.values(CONFIG.collections);

    const [invoiceMonths, lastRun, counts] = await Promise.all([
      orError('invoices', getInvoiceMonths(db)),
      orError('last run', getLastRun(db)),
      Promise.all(
        collectionNames.map(async (col) => {
          try {
            const count = await db.collection(col).countDocuments();
            return { name: col, count };
          } catch {
            return { name: col, count: 0 };
          }
        })
      ),
    ]);

    const commandsCount = counts.find((c) => c.name === 'COMMANDS')?.count ?? 0;
    const runsCount = counts.find((c) => c.name === 'runs')?.count ?? 0;

    let errorRunsCount = 0;
    try {
      errorRunsCount = await db.collection('runs').countDocuments({ status: 'error' });
    } catch {
      errorRunsCount = 0;
    }

    return NextResponse.json({
      connected: true,
      commandsCount,
      runsCount,
      errorRunsCount,
      collections: counts,
      invoiceMonths,
      lastRun,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[dashboard/stats] MongoDB error:', message);
    return NextResponse.json(
      {
        connected: false,
        commandsCount: 0,
        runsCount: 0,
        errorRunsCount: 0,
        collections: [],
        error: message,
      },
      { status: 500 }
    );
  }
}
