'use client';

import { Fragment, useState } from 'react';
import { isCountedManual, type AdvanceStatus, type IncomeSourceRow, type MonthLine } from '@/lib/income-months';

export interface IncomeMonthsData {
  topics: { total: MonthLine; months: MonthLine[] }[];
  advances: AdvanceStatus[];
  names: Record<string, string>;
}

const FILE_LABELS: Record<string, string> = { MUCARIM: 'מוכרים', MUTAVIM: 'מוטבים', SHARATIM: 'שרתים/מזכירים', HASAOT: 'הסעות', MOADON: 'מועדוניות', SHEFI: 'שפ"י' };
const SOURCE_LABELS = { invoice: 'חשבוניות', manual: 'ידניים', detail: 'קובץ מפורט' } as const;

const money = (n: number) => n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const showMonth = (m: string) => (m ? m.split('-').reverse().join('/') : 'ללא');
const th = 'px-3 py-2 text-xs font-medium text-[#636c76]';

function Amount({ value, strong }: { value: number | null; strong?: boolean }) {
  if (value === null) return <td className="px-3 py-2 text-xs text-[#636c76]">אין קובץ</td>;
  // עיגול אגורות של סכימת מספרים עשרוניים אינו פער
  const v = Math.abs(value) < 0.005 ? 0 : value;
  return <td className={`px-3 py-2 font-mono whitespace-nowrap ${strong ? 'font-bold' : ''} ${v < 0 ? 'text-[#cf222e]' : 'text-[#1f2328]'}`}>{money(v)}</td>;
}

function Amounts({ line, strong }: { line: MonthLine; strong?: boolean }) {
  return (
    <>
      <Amount value={line.invoices} strong={strong} />
      <Amount value={line.deduction} strong={strong} />
      <Amount value={line.manual} strong={strong} />
      <Amount value={line.received} strong />
      <Amount value={line.detail} strong={strong} />
      <Amount value={line.gap} strong={strong} />
    </>
  );
}

function sourceLabel(r: IncomeSourceRow): string {
  if (r.source === 'detail') return FILE_LABELS[r.label] ?? r.label;
  if (r.source === 'manual' && !isCountedManual(r)) return `${r.label || 'ללא סוג'} (מוצג בלבד, לא נכנס לסכום)`;
  return r.label;
}

/** חשבוניות וידניים מול מוכרים/מוטבים, לפי נושא וחודש תחולה — ההשוואה שבלשונית "הכנסות משרד החינוך" בגיליונות. */
export default function IncomeByMonth({ data }: { data: IncomeMonthsData }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#d1d9e0] rounded-xl overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#d1d9e0] bg-[#f6f8fa]">
          <h3 className="text-sm font-semibold text-[#1f2328]">השוואת הכנסות לפי חודש תחולה (כל המוסדות)</h3>
          <p className="text-xs text-[#636c76] mt-0.5">
            סכום כל ההפרש לתשלום לכל חודשי התחולה של הפרויקט. פער חיובי = חושב בקובץ המפורט ועוד לא התקבל. לחיצה על שורה פותחת את המקורות.
          </p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[#f6f8fa] border-b border-[#d1d9e0] text-right">
              <th className={th}>נושא / תחולה</th>
              <th className={th}>חשבוניות</th>
              <th className={th}>ניכוי מקדמה</th>
              <th className={th}>מקדמה בידניים</th>
              <th className={th}>סה&quot;כ התקבל</th>
              <th className={th}>מוכרים / מוטבים</th>
              <th className={th}>פער</th>
            </tr>
          </thead>
          <tbody>
            {data.topics.map(({ total, months }) => (
              <Fragment key={total.code}>
                <tr className="border-b border-[#d1d9e0] bg-[#f6f8fa]">
                  <td className="px-3 py-2 font-semibold text-[#1f2328]">{total.code}{data.names[total.code] ? ` — ${data.names[total.code]}` : ''}</td>
                  <Amounts line={total} strong />
                </tr>
                {months.map((line) => {
                  const key = `${line.code}|${line.month}`;
                  return (
                    <Fragment key={key}>
                      <tr className="border-b border-[#f0f3f6]">
                        <td className="px-3 py-2">
                          <button onClick={() => toggle(key)} aria-expanded={open.has(key)} className="text-[#0969da] hover:underline">
                            {open.has(key) ? '▾' : '◂'} {showMonth(line.month)}
                          </button>
                        </td>
                        <Amounts line={line} />
                      </tr>
                      {open.has(key) && line.sources.map((r, i) => (
                        <tr key={i} className="border-b border-[#f0f3f6] bg-[#fbfcfd] text-xs text-[#636c76]">
                          <td className="px-6 py-1.5">{SOURCE_LABELS[r.source]}</td>
                          <td className="px-3 py-1.5" colSpan={2}>חודש חישוב {showMonth(r.calcMonth)}</td>
                          <td className="px-3 py-1.5" colSpan={2}>{sourceLabel(r)}</td>
                          <td className="px-3 py-1.5">{r.rows} שורות</td>
                          <td className="px-3 py-1.5 font-mono whitespace-nowrap">{money(r.amount)}</td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
                {months.length === 0 && <tr><td colSpan={7} className="px-3 py-2 text-xs text-[#636c76]">אין נתונים בטווח התחולה</td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {data.advances.length > 0 && (
        <div className="bg-white border border-[#d1d9e0] rounded-xl overflow-x-auto">
          <h3 className="px-4 py-3 text-sm font-semibold text-[#1f2328] border-b border-[#d1d9e0] bg-[#f6f8fa]">מצב המקדמות</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#d1d9e0] text-right">
                <th className={th}>נושא</th><th className={th}>התקבל כמקדמה</th><th className={th}>קוזז</th><th className={th}>עוד לא קוזז</th>
              </tr>
            </thead>
            <tbody>
              {data.advances.map((a) => (
                <tr key={a.code} className="border-b border-[#f0f3f6]">
                  <td className="px-3 py-2">{a.code}</td>
                  <Amount value={a.given} /><Amount value={a.deducted} /><Amount value={a.open} strong />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
