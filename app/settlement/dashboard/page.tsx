'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { NO_OPERATOR } from '@/lib/dashboard';
import { boardToCells, buildBoard, type BoardStatus } from '@/lib/summary-board';

type Row = BoardStatus & { project: { budget_year: string }; breakdown: { operatorBudgetIsNegative: boolean } };

const ALL = '';
const NONE = NO_OPERATOR;

/** שקלים שלמים, כמו בגיליון. עיגול שמגיע לאפס מוצג כ-0 ולא כ-"-0". */
function money(n: number): string {
  return (Math.round(n) || 0).toLocaleString('he-IL');
}

const ROW_STYLE = {
  total: 'font-semibold bg-[#f6f8fa]',
  balance: 'font-bold bg-[#ddf4ff]',
  info: 'bg-white text-[#636c76]',
} as const;

export default function SettlementDashboardPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const canManage = role === 'admin' || role === 'super_admin' || role === 'program_manager';

  const [rows, setRows] = useState<Row[]>([]);
  const [operator, setOperator] = useState(ALL);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status === 'loading') return;
    if (!canManage) router.replace('/');
  }, [status, canManage, router]);

  // כרטיס המפעיל בדשבורד פותח את הלוח מסונן
  useEffect(() => {
    setOperator(new URLSearchParams(window.location.search).get('operator') ?? ALL);
  }, []);

  useEffect(() => {
    if (!canManage) return;
    fetch('/api/settlement/dashboard')
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        setRows(d.rows ?? []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [canManage]);

  if (status === 'loading' || !canManage) {
    return <div className="p-8 text-[#636c76] text-sm">טוען...</div>;
  }

  const operators = [...new Set(rows.map((r) => r.project.operator_name).filter(Boolean))].sort();
  const shown = operator === ALL ? rows : rows.filter((r) => r.project.operator_name === (operator === NONE ? '' : operator));
  const operatorLabel = operator === ALL ? 'כל המפעילים' : operator === NONE ? 'ללא מפעיל' : operator;
  const board = buildBoard(shown);
  const today = new Date().toLocaleDateString('he-IL');
  const title = `ריכוז התחשבנות פרויקטים — ${operatorLabel} — ${today}`;

  async function handleExcel() {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet(boardToCells(shown, title));
    for (const cell of Object.values(sheet)) if (cell?.t === 'n') cell.z = '#,##0.00';
    sheet['!cols'] = [{ wch: 34 }, ...shown.map(() => ({ wch: 20 })), { wch: 18 }];
    const book = XLSX.utils.book_new();
    book.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(book, sheet, 'ריכוז');
    XLSX.writeFile(book, `ריכוז התחשבנות ${new Date().toLocaleDateString('en-CA')}.xlsx`);
  }

  const button = 'px-3 py-1.5 text-sm border border-[#d1d9e0] rounded-lg bg-white hover:bg-[#f0f3f6]';

  return (
    <div>
      <style>{'@media print { @page { size: A4 landscape; margin: 10mm; } }'}</style>
      <div className="mb-4 flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-[#1f2328]">לוח ריכוז פרויקטים</h1>
          <p className="text-sm text-[#636c76] mt-0.5">{operatorLabel} · {shown.length} פרויקטים פתוחים, נכון ל-{today}</p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <button onClick={handleExcel} disabled={shown.length === 0} className={button}>ייצוא ל-Excel</button>
          <button onClick={() => window.print()} disabled={shown.length === 0} className={button}>הדפסה</button>
        </div>
      </div>

      <label className="mb-4 flex items-center gap-2 text-sm text-[#1f2328] print:hidden">
        מפעיל:
        <select value={operator} onChange={(e) => setOperator(e.target.value)} className={`${button} min-w-56`}>
          <option value={ALL}>כל המפעילים</option>
          {operators.map((o) => <option key={o} value={o}>{o}</option>)}
          {rows.some((r) => !r.project.operator_name) && <option value={NONE}>ללא מפעיל</option>}
        </select>
      </label>

      {error && <div role="alert" className="mb-4 p-3 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-sm text-[#cf222e]">{error}</div>}

      <div className="bg-white border border-[#d1d9e0] rounded-xl overflow-x-auto print:overflow-visible print:border-0">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#636c76]">טוען...</div>
        ) : shown.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#636c76]">אין פרויקטים פתוחים</div>
        ) : (
          <table className="w-full text-sm print:text-[10px]">
            <thead>
              <tr className="bg-[#f6f8fa] border-b border-[#d1d9e0] text-right align-bottom">
                <th className="px-3 py-3 text-xs font-medium text-[#636c76] sticky right-0 bg-[#f6f8fa] print:static">פרוט</th>
                {shown.map((r) => (
                  <th key={r.project._id} className="px-3 py-3 min-w-28 print:min-w-0">
                    <Link href={`/projects/${r.project._id}`} className="text-[#0969da] hover:underline font-semibold">{r.project.name}</Link>
                    <span className="block text-xs font-normal text-[#636c76]">
                      {r.project.budget_year}{r.breakdown.operatorBudgetIsNegative && <span className="text-[#9a6700]"> · ⚠️ תקציב שלילי</span>}
                    </span>
                  </th>
                ))}
                <th className="px-3 py-3 font-semibold text-[#1f2328] sticky left-0 bg-[#f6f8fa] print:static">סה&quot;כ</th>
              </tr>
            </thead>
            <tbody>
              {board.map((row) => (
                <tr key={row.label} className={`border-b border-[#f0f3f6] ${row.kind ? ROW_STYLE[row.kind] : 'bg-white'}`}>
                  <th scope="row" className={`px-3 py-2.5 text-right min-w-56 print:min-w-0 sticky right-0 bg-[inherit] print:static ${row.kind === 'total' || row.kind === 'balance' ? 'font-bold' : 'font-normal'}`}>{row.label}</th>
                  {row.values.map((v, i) => (
                    <td key={shown[i].project._id} className={`px-3 py-2.5 font-mono whitespace-nowrap ${v < -0.5 ? 'text-[#cf222e]' : ''}`}>{money(v)}</td>
                  ))}
                  <td className={`px-3 py-2.5 font-mono font-semibold whitespace-nowrap sticky left-0 bg-[inherit] print:static ${row.total < -0.5 ? 'text-[#cf222e]' : ''}`}>{money(row.total)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row" className="px-3 py-2.5 text-right font-normal text-[#636c76]">סעיף</th>
                {shown.map((r) => <td key={r.project._id} className="px-3 py-2.5 text-[#636c76]">{r.project.tabar_section}</td>)}
                <td />
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
