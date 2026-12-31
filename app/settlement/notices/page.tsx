'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import NoticeDocument from '@/app/components/NoticeDocument';
import { chargeAmount } from '@/lib/charges';
import type { Notice, NoticeLine } from '@/lib/notices';
import type { BoardStatus } from '@/lib/summary-board';

type Row = BoardStatus & { project: { budget_year: string } };

const STATUS: Record<Notice['status'], { text: string; color: string }> = {
  pending: { text: 'ממתינה לתשלום', color: 'bg-[#fff8c5] text-[#9a6700]' },
  paid: { text: 'שולמה', color: 'bg-[#dafbe1] text-[#1a7f37]' },
  not_paid: { text: 'לא שולמה', color: 'bg-[#fff0f0] text-[#cf222e]' },
  replaced: { text: 'הוחלפה', color: 'bg-[#f0f3f6] text-[#636c76]' },
  mixed: { text: 'עודכנה חלקית', color: 'bg-[#fff8c5] text-[#9a6700]' },
};
const LINE_STATUS = { pending: 'ממתין', paid: 'נרשם', not_paid: 'לא שולם', replaced: 'הוחלף' } as const;

function Money({ value, bold }: { value: number; bold?: boolean }) {
  return (
    <span dir="ltr" className={`font-mono whitespace-nowrap ${bold ? 'font-bold' : ''} ${value < 0 ? 'text-[#cf222e]' : 'text-[#1f2328]'}`}>
      {value.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₪
    </span>
  );
}

const date = (d: string | Date) => new Date(d).toLocaleDateString('he-IL');
const totalLabel = (total: number) => (total < 0 ? 'סה"כ לקיזוז מהמפעיל' : 'סה"כ לתשלום למפעיל');
const cell = 'px-4 py-2 text-right';
const button = 'px-3 py-1.5 text-sm border border-[#d1d9e0] rounded-lg bg-white hover:bg-[#f0f3f6]';

export default function NoticesPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const canManage = role === 'admin' || role === 'super_admin' || role === 'program_manager';

  const [rows, setRows] = useState<Row[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [operator, setOperator] = useState('');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (status !== 'loading' && !canManage) router.replace('/');
  }, [status, canManage, router]);

  const load = useCallback(async () => {
    try {
      const [board, list] = await Promise.all(['/api/settlement/dashboard', '/api/settlement/notices'].map(async (url) => {
        const res = await fetch(url);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'שגיאה');
        return data;
      }));
      setRows(board.rows ?? []);
      setNotices(list.notices ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (canManage) load(); }, [canManage, load]);

  async function send(url: string, method: 'POST' | 'PATCH', body: object): Promise<string | null> {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה');
      setPayingId(null);
      return data.id ?? null;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
      return null;
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (status === 'loading' || !canManage || loading) return <div className="p-8 text-[#636c76] text-sm">טוען...</div>;

  const operators = [...new Set([...rows.map((r) => r.project.operator_name), ...notices.map((n) => n.operator_name)].filter(Boolean))].sort();
  const projects = rows
    .filter((r) => operator && r.project.operator_name === operator)
    .map((r) => ({ ...r.project, amount: chargeAmount(r.breakdown.calculatedTotal) ?? 0, pending: r.pendingCharge !== null }));
  const included = projects.filter((p) => p.amount !== 0 && !excluded.has(p._id));
  const total = included.reduce((sum, p) => sum + p.amount, 0);
  const shown = notices.filter((n) => !operator || n.operator_name === operator);

  async function issue() {
    const replace = included.some((p) => p.pending);
    const sum = total.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const question = `${replace ? 'יש כבר הודעה שממתינה לחלק מהפרויקטים, והיא תוחלף בשלמותה. ' : ''}להוציא ל${operator} הודעת חיוב על ${included.length} פרויקטים, בסך \u200e${sum} ₪? היתרות יתעדכנו רק אחרי אישור התשלום.`;
    if (!confirm(question)) return;
    const id = await send('/api/settlement/notices', 'POST', { operator_name: operator, project_ids: included.map((p) => p._id), replace_pending: replace });
    if (id) setOpenId(id);
  }

  return (
    <div className="max-w-5xl print:max-w-none">
      <style>{'@media print { @page { size: A4 landscape; margin: 10mm; } html, body { background: white !important; } }'}</style>
      <div className="print:hidden">
        <h1 className="text-xl font-bold text-[#1f2328]">הודעות חיוב למפעיל</h1>
        <p className="text-sm text-[#636c76] mt-0.5 mb-4">הודעה אחת לכל הפרויקטים של המפעיל: יתרה בפלוס לתשלום, יתרה במינוס לקיזוז, וסה&quot;כ. התשלום נרשם בכל פרויקט בנפרד.</p>

        <label className="mb-4 flex items-center gap-2 text-sm text-[#1f2328]">
          מפעיל:
          <select value={operator} onChange={(e) => { setOperator(e.target.value); setExcluded(new Set()); }} className={`${button} min-w-56`}>
            <option value="">בחר מפעיל להוצאת הודעה</option>
            {operators.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>

        {error && <div role="alert" className="mb-4 p-3 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-sm text-[#cf222e]">{error}</div>}

        {operator && (
          <div className="mb-6 bg-white border border-[#d1d9e0] rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#f6f8fa] border-b border-[#d1d9e0] text-xs text-[#636c76]">
                  <th className={`${cell} w-10`}></th><th className={cell}>פרויקט</th><th className={cell}>סעיף</th><th className={cell}>יתרה</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p._id} className="border-b border-[#f0f3f6]">
                    <td className={cell}>
                      <input type="checkbox" aria-label={`לכלול את ${p.name}`} disabled={p.amount === 0} checked={p.amount !== 0 && !excluded.has(p._id)}
                        onChange={() => setExcluded((prev) => { const next = new Set(prev); if (!next.delete(p._id)) next.add(p._id); return next; })} />
                    </td>
                    <td className={cell}>
                      <Link href={`/projects/${p._id}`} className="text-[#0969da] hover:underline">{p.name}</Link> <span className="text-xs text-[#636c76]">{p.budget_year}</span>
                      {p.pending && <span className="text-xs text-[#9a6700]"> · יש הודעה ממתינה</span>}
                    </td>
                    <td className={`${cell} text-[#636c76]`}>{p.tabar_section}</td>
                    <td className={cell}><Money value={p.amount} /></td>
                  </tr>
                ))}
                <tr className="bg-[#ddf4ff] font-bold">
                  <td /><td className={cell} colSpan={2}>{totalLabel(total)}</td><td className={cell}><Money value={Math.round(total * 100) / 100 || 0} bold /></td>
                </tr>
              </tbody>
            </table>
            <div className="p-4">
              <button onClick={issue} disabled={busy || included.length === 0} className="px-4 py-2 bg-[#1f883d] text-white text-sm font-medium rounded-lg hover:bg-[#1a7f37] disabled:opacity-50">
                {busy ? 'רגע...' : '+ הוצא הודעת חיוב'}
              </button>
            </div>
          </div>
        )}

        <h2 className="text-sm font-semibold text-[#1f2328] mb-2">הודעות שהוצאו{operator ? ` ל${operator}` : ''}</h2>
        {shown.length === 0 && <p className="text-sm text-[#636c76]">אין הודעות חיוב מרוכזות עדיין</p>}
      </div>

      {shown.map((n) => (
        <section key={n._id} className={`mb-3 bg-white border border-[#d1d9e0] rounded-xl overflow-hidden print:border-0 print:rounded-none ${openId === n._id ? '' : 'print:hidden'}`}>
          <div className="px-4 py-3 flex items-center gap-3 flex-wrap text-sm print:hidden">
            <strong>{n.operator_name}</strong>
            <span className="text-[#636c76]">{date(n.created_at)}</span>
            <span className={`px-2 py-0.5 rounded-full text-xs ${STATUS[n.status].color}`}>{STATUS[n.status].text}{n.status === 'paid' && n.paid_date ? ` ${date(n.paid_date)}` : ''}</span>
            <Money value={n.total} bold />
            <span className="flex-1" />
            <span className="flex items-center gap-2">
              {payingId === n._id ? (
                <>
                  <input aria-label="תאריך תשלום" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" />
                  <button disabled={busy} onClick={() => send(`/api/settlement/notices/${n._id}`, 'PATCH', { action: 'paid', paid_date: payDate })} className="text-xs text-[#1a7f37] font-medium">אשר ורשום בכל פרויקט</button>
                  <button onClick={() => setPayingId(null)} className="text-xs text-[#636c76]">ביטול</button>
                </>
              ) : (
                <>
                  {n.lines.some((l) => l.status === 'pending') && (
                    <>
                      <button disabled={busy} onClick={() => { setPayingId(n._id); setOpenId(n._id); setPayDate(new Date().toLocaleDateString('en-CA')); }} className="text-xs text-white bg-[#1f883d] rounded px-2 py-1">שולמה</button>
                      <button disabled={busy} onClick={() => confirm('לסגור את ההודעה בלי תשלום? היתרות לא ישתנו.') && send(`/api/settlement/notices/${n._id}`, 'PATCH', { action: 'not_paid' })} className="text-xs border border-[#d1d9e0] rounded px-2 py-1">לא שולמה</button>
                    </>
                  )}
                  {(n.status === 'paid' || n.status === 'not_paid') && (
                    <button disabled={busy} onClick={() => confirm('להחזיר את ההודעה למצב ממתין? הרישום יבוטל בכל הפרויקטים שבה.') && send(`/api/settlement/notices/${n._id}`, 'PATCH', { action: 'reopen' })} className="text-xs text-[#0969da] hover:underline">בטל סימון</button>
                  )}
                </>
              )}
              {openId === n._id && <button onClick={() => window.print()} className="text-xs border border-[#d1d9e0] rounded px-2 py-1">הדפסה</button>}
              <button aria-expanded={openId === n._id} onClick={() => setOpenId(openId === n._id ? null : n._id)} className="text-xs text-[#0969da] hover:underline">{openId === n._id ? 'סגור פירוט' : `פירוט (${n.lines.length} פרויקטים)`}</button>
            </span>
          </div>
          {openId === n._id && (
            <>
              <div className="print:hidden"><NoticeTable lines={n.lines} total={n.total} /></div>
              <div className="hidden print:block"><NoticeDocument notice={n} /></div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}

function NoticeTable({ lines, total }: { lines: NoticeLine[]; total: number }) {
  return (
    <table className="w-full text-sm border-t border-[#d1d9e0]">
      <thead>
        <tr className="bg-[#f6f8fa] text-xs text-[#636c76]">
          <th className={cell}>פרויקט</th><th className={cell}>שנה</th><th className={cell}>סעיף</th><th className={cell}>סכום</th><th className={`${cell}`}>רישום בפרויקט</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.project_id} className="border-t border-[#f0f3f6]">
            <td className={cell}>{l.name}</td>
            <td className={`${cell} text-[#636c76]`}>{l.budget_year}</td>
            <td className={`${cell} text-[#636c76]`}>{l.tabar_section}</td>
            <td className={cell}><Money value={l.amount} /></td>
            <td className={`${cell} text-xs text-[#636c76]`}>{LINE_STATUS[l.status]}{l.status === 'paid' && l.paid !== l.amount && <> <Money value={l.paid} /></>}</td>
          </tr>
        ))}
        <tr className="bg-[#ddf4ff] font-bold">
          <td className={cell} colSpan={3}>{totalLabel(total)}</td><td className={cell}><Money value={total} bold /></td><td />
        </tr>
      </tbody>
    </table>
  );
}
