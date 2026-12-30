import type { Db } from 'mongodb';
import { INVOICE_AMOUNT, variants, type TopicFile } from './income-detail';
import type { IncomeSource, IncomeSourceRow } from './income-months';

const month = (field: string) => ({ $dateToString: { date: `$${field}`, format: '%Y-%m', onNull: '' } });

/** שורות המקור לכל חודשי התחולה של הפרויקט, בלי הגבלה על חודש החישוב. */
export async function getIncomeSourceRows(db: Db, topics: TopicFile[], from: Date, to: Date): Promise<IncomeSourceRow[]> {
  async function read(source: IncomeSource, collection: string, codes: string[], amount: unknown, label: unknown): Promise<IncomeSourceRow[]> {
    if (codes.length === 0) return [];
    const docs = await db
      .collection(collection)
      .aggregate([
        { $match: { קוד_נושא: { $in: variants(codes) }, חודש_תחולה: { $gte: from, $lte: to } } },
        {
          $group: {
            _id: { code: { $toString: '$קוד_נושא' }, month: month('חודש_תחולה'), calc: month('חודש_חישוב'), label },
            amount: { $sum: amount },
            rows: { $sum: 1 },
          },
        },
        { $sort: { '_id.month': 1, '_id.calc': 1 } },
      ])
      .toArray();
    return docs.map((d) => ({
      source, code: d._id.code, month: d._id.month, calcMonth: d._id.calc, label: String(d._id.label ?? ''), amount: d.amount, rows: d.rows,
    }));
  }

  const codes = topics.map((t) => t.code);
  const withDetail = topics.filter((t) => t.file && t.hasAmounts);
  const files = [...new Set(withDetail.map((t) => t.file!))];
  const parts = await Promise.all([
    read('invoice', 'CHESHBONIT', codes, INVOICE_AMOUNT, { $ifNull: ['$הערות', ''] }),
    read('manual', 'YADANIIM', codes, '$סכום_מחושב', { $ifNull: ['$סוג_תשלום', ''] }),
    ...files.map((file) =>
      read('detail', file, withDetail.filter((t) => t.file === file).map((t) => t.code), '$הפרש_מחושב', { $literal: file })),
  ]);
  return parts.flat();
}
