'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { AuditItem, AuditResult, AuditRow, AuditTopic, Cell, ControlKind, UnmappedTopic } from '@/lib/audit';

/* ─── Formatting ─────────────────────────────────────────── */
const HE_MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
function fmtMonth(ym: string | null): string {
  if (!ym) return '—';
  const [y, m] = ym.split('-').map(Number);
  return m >= 1 && m <= 12 ? `${HE_MONTHS[m - 1]} ${y}` : ym;
}
const shortMonth = (ym: string | null) => (ym ? `${+ym.split('-')[1]}.${ym.split('-')[0].slice(2)}` : '—');
function fmtNum(n: number): string {
  const r = Math.round(n * 100) / 100;
  return r.toLocaleString('he-IL', { maximumFractionDigits: 2 });
}
function fmtDiff(n: number): string {
  if (Math.abs(n) < 0.005) return '0';
  return (n > 0 ? '+' : '−') + fmtNum(Math.abs(n));
}
const fmtMoney = (n: number) => `${n < 0 ? '−' : ''}${Math.round(Math.abs(n)).toLocaleString('he-IL')} ₪`;
const label = (f: string) => f.replace(/_/g, ' ');
const diffCls = (d: number) => (Math.abs(d) < 0.005 ? 'text-[#8c959f]' : d < 0 ? 'text-[#cf222e] font-semibold' : 'text-[#116329] font-semibold');

const KIND: Record<ControlKind, { label: string; bg: string; fg: string; hint: string }> = {
  shotef:      { label: 'שוטף',                 bg: '#ddf4ff', fg: '#0550ae', hint: 'כמות בלבד, מול השוטף של החודש האחרון ששולם' },
  retro_full:  { label: 'הפרש — השוואה מלאה',   bg: '#fff8c5', fg: '#7d4e00', hint: 'כמות, תעריף וסך הכל, מול הפעם האחרונה ששולם לאותה תחולה' },
  retro_first: { label: 'תשלום ראשון לתחולה',  bg: '#fbefff', fg: '#8250df', hint: 'שולם = 0: כמויות, מול השוטף של החודש האחרון ששולם' },
};

/* ─── Comparison table: תת נושא ← מוסד ← שדות (נוכחי | קודם | הפרש) ─────────── */

function sumCells(rows: AuditRow[], fields: string[], rate: string[]): Record<string, Cell | null> {
  const out: Record<string, Cell | null> = {};
  for (const f of fields) {
    if (rate.includes(f)) { out[f] = null; continue; }
    const c = { curr: 0, prev: 0, diff: 0 };
    for (const r of rows) { const v = r.values[f]; if (v) { c.curr += v.curr; c.prev += v.prev; c.diff += v.diff; } }
    out[f] = c;
  }
  return out;
}

function Cells({ cells, fields, bold }: { cells: Record<string, Cell | null | undefined>; fields: string[]; bold?: boolean }) {
  return (
    <>
      {fields.flatMap(f => {
        const c = cells[f];
        const b = bold ? 'font-semibold' : '';
        return [
          <td key={`${f}c`} className={`px-2 py-1 border border-[#e6e9ed] text-left whitespace-nowrap ${b}`}>{c ? fmtNum(c.curr) : '—'}</td>,
          <td key={`${f}p`} className={`px-2 py-1 border border-[#e6e9ed] text-left whitespace-nowrap text-[#636c76] ${b}`}>{c ? fmtNum(c.prev) : '—'}</td>,
          <td key={`${f}d`} className={`px-2 py-1 border border-[#e6e9ed] text-left whitespace-nowrap ${c ? diffCls(c.diff) : 'text-[#8c959f]'}`}>{c ? fmtDiff(c.diff) : '—'}</td>,
        ];
      })}
    </>
  );
}

function CompareTable({ item, onlyDiff }: { item: AuditItem; onlyDiff: boolean }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const fields = item.compared;
  const hasSub = item.subtopic_fields.length > 0;
  const hasInst = item.institution_fields.length > 0;

  const groups = useMemo(() => {
    const m = new Map<string, AuditRow[]>();
    for (const r of item.rows) m.set(r.subtopic, [...(m.get(r.subtopic) ?? []), r]);
    return [...m.entries()].map(([sub, rows]) => ({ sub, rows, has_diff: rows.some(r => r.has_diff) }));
  }, [item.rows]);

  if (fields.length === 0 || item.rows.length === 0) return null;
  const toggle = (k: string) => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const visible = groups.filter(g => !onlyDiff || g.has_diff);

  return (
    <div className="overflow-x-auto px-4 pb-3">
      <table className="text-xs border-collapse min-w-full">
        <thead>
          <tr className="bg-[#f0f3f6] text-[#636c76]">
            <th rowSpan={2} className="px-2 py-1.5 border border-[#d1d9e0] text-right whitespace-nowrap">
              {[hasSub ? item.subtopic_fields.map(label).join(' / ') : '', hasInst ? item.institution_fields.map(label).join(' / ') : ''].filter(Boolean).join(' ← ') || 'שורה'}
            </th>
            {fields.map(f => (
              <th key={f} colSpan={3} className={`px-2 py-1.5 border border-[#d1d9e0] text-center whitespace-nowrap ${item.qty_fields.includes(f) ? '' : item.rate_fields.includes(f) ? 'bg-[#fff8c5]' : 'bg-[#dafbe1]'}`}>
                {label(f)}{item.rate_fields.includes(f) ? ' (תעריף)' : item.qty_fields.includes(f) ? ' (כמות)' : ''}
              </th>
            ))}
          </tr>
          <tr className="bg-[#f6f8fa] text-[10px] text-[#636c76]">
            {fields.flatMap(f => [
              <th key={`${f}c`} className="px-2 py-1 border border-[#d1d9e0] font-normal">נוכחי</th>,
              <th key={`${f}p`} className="px-2 py-1 border border-[#d1d9e0] font-normal">קודם</th>,
              <th key={`${f}d`} className="px-2 py-1 border border-[#d1d9e0] font-semibold text-[#1f2328]">הפרש</th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {visible.map(g => {
            const isOpen = open.has(g.sub) || !hasInst;
            const rows = g.rows.filter(r => !onlyDiff || r.has_diff);
            return (
              <Fragment key={g.sub}>
                {hasInst && (
                  <tr className="bg-[#f6f8fa] cursor-pointer hover:bg-[#eaeef2]" onClick={() => toggle(g.sub)}>
                    <td className="px-2 py-1.5 border border-[#e6e9ed] font-semibold whitespace-nowrap">
                      <span className="text-[#636c76] ml-1">{isOpen ? '▼' : '▶'}</span>{g.sub || 'ללא תת נושא'}
                      <span className="text-[10px] font-normal text-[#636c76] mr-2">{g.rows.length} מוסדות</span>
                    </td>
                    <Cells cells={sumCells(g.rows, fields, item.rate_fields)} fields={fields} bold />
                  </tr>
                )}
                {isOpen && rows.map((r, i) => (
                  <tr key={i} className="bg-white">
                    <td className={`px-2 py-1 border border-[#e6e9ed] whitespace-nowrap ${hasInst ? 'pr-6' : 'font-semibold'}`}>{(hasInst ? r.institution : r.subtopic) || '—'}</td>
                    <Cells cells={r.values} fields={fields} />
                  </tr>
                ))}
              </Fragment>
            );
          })}
          <tr className="bg-[#eaeef2]">
            <td className="px-2 py-1.5 border border-[#d1d9e0] font-bold">סה&quot;כ</td>
            <Cells cells={item.totals} fields={fields} bold />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ─── Item + topic ───────────────────────────────────────── */

function ItemBlock({ item, onlyDiff }: { item: AuditItem; onlyDiff: boolean }) {
  const k = KIND[item.kind];
  const diffRows = item.rows.filter(r => r.has_diff).length;
  return (
    <div className="border-t border-[#d1d9e0]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 bg-[#fafbfc]">
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: k.bg, color: k.fg }} title={k.hint}>{k.label}</span>
        <span className="text-sm font-bold text-[#1f2328]">תחולה {fmtMonth(item.tachula)}</span>
        <span className="text-xs text-[#636c76]">
          {item.compare_month ? `מול חישוב ${shortMonth(item.compare_month)}, תחולה ${shortMonth(item.compare_tachula)}` : 'אין חודש השוואה'}
        </span>
        <span className="text-xs text-[#636c76] mr-auto">
          הפרש בחשבונית <strong className={item.payment < 0 ? 'text-[#cf222e]' : 'text-[#116329]'}>{fmtMoney(item.payment)}</strong>
          {item.kind !== 'shotef' && <> · שולם קודם {fmtMoney(item.shulam)}</>}
        </span>
        {item.compare_month && (item.has_diff
          ? <span className="text-xs text-[#9a6700]">{diffRows} שורות עם הפרש</span>
          : <span className="text-xs text-[#1a7f37]">✅ ללא הפרש</span>)}
      </div>
      {item.note && <p className="px-4 py-1.5 text-xs text-[#9a6700] bg-[#fff8c5]/50">{item.note}</p>}
      <CompareTable item={item} onlyDiff={onlyDiff && !!item.compare_month} />
    </div>
  );
}

function TopicCard({ topic, expanded, onToggle, onlyDiff }: { topic: AuditTopic; expanded: boolean; onToggle: () => void; onlyDiff: boolean }) {
  const pay = topic.items.reduce((t, i) => t + i.payment, 0);
  return (
    <div className="rounded-xl overflow-hidden mb-2 border" style={{ borderColor: topic.has_diff ? '#e36209' : '#d1d9e0' }}>
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-right hover:brightness-95"
        style={{ background: topic.has_diff ? '#fff8f0' : '#f6f8fa' }}>
        <div className="flex items-center gap-3 min-w-0">
          <span>{topic.has_diff ? '🟡' : '✅'}</span>
          <div className="min-w-0">
            <p className="font-bold text-sm text-[#1f2328] truncate">נושא {topic.code}{topic.name ? ` — ${topic.name}` : ''}</p>
            <p className="text-xs text-[#636c76]">
              <span className="font-mono">{topic.collection}</span>
              {topic.mapped_by === 'guide' && <span className="mx-1 px-1.5 py-0.5 rounded bg-[#ddf4ff] text-[#0550ae]" title="לנושא אין קובץ במיפוי הנושאים; הקובץ נקבע לפי שיוך הנושאים למודלים באוגדן התקצוב של משרד החינוך">שויך לפי אוגדן המשרד</span>}
              {' · '}{topic.items.length} תחולות
              {topic.items.length > 1 && ` (${topic.items.map(i => shortMonth(i.tachula)).join(', ')})`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={`text-sm font-semibold ${pay < 0 ? 'text-[#cf222e]' : 'text-[#116329]'}`}>{fmtMoney(pay)}</span>
          <span className="text-xs text-[#636c76]">{expanded ? '▲' : '▼'}</span>
        </div>
      </button>
      {expanded && topic.items.map((it, i) => <ItemBlock key={i} item={it} onlyDiff={onlyDiff} />)}
    </div>
  );
}

function Section({ title, hint, topics, expanded, toggle, onlyDiff, showClean }: {
  title: string; hint: string; topics: AuditTopic[]; expanded: Set<string>; toggle: (k: string) => void; onlyDiff: boolean; showClean: boolean;
}) {
  const shown = showClean ? topics : topics.filter(t => t.has_diff);
  if (topics.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h2 className="text-lg font-bold text-[#1f2328]">{title}</h2>
        <span className="text-xs text-[#636c76]">{hint}</span>
        <span className="text-xs text-[#636c76] mr-auto">{topics.filter(t => t.has_diff).length} עם הפרש מתוך {topics.length}</span>
      </div>
      {shown.length === 0
        ? <p className="text-sm text-[#1a7f37] bg-[#dafbe1] rounded-lg px-4 py-3">✅ אין הפרשים. סמן &quot;הצג נושאים ללא הפרש&quot; כדי לראות אותם.</p>
        : shown.map(t => <TopicCard key={`${title}${t.code}`} topic={t} expanded={expanded.has(`${title}${t.code}`)} onToggle={() => toggle(`${title}${t.code}`)} onlyDiff={onlyDiff} />)}
    </section>
  );
}

function UnmappedSection({ items }: { items: UnmappedTopic[] }) {
  if (items.length === 0) return null;
  const total = items.reduce((t, u) => t + u.items.reduce((s, i) => s + i.payment, 0), 0);
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h2 className="text-lg font-bold text-[#1f2328]">נושאים ללא קובץ מפורט</h2>
        <span className="text-xs text-[#636c76]">התקבל כסף אבל אין קובץ מית&quot;ר להשוואה — לא במיפוי הנושאים ולא באוגדן המשרד.</span>
        <span className="text-xs text-[#636c76] mr-auto">סה&quot;כ {fmtMoney(total)}</span>
      </div>
      <div className="overflow-x-auto bg-white border border-[#d1d9e0] rounded-xl">
        <table className="w-full text-sm border-collapse">
          <thead><tr className="bg-[#f0f3f6] text-xs text-[#636c76]">
            {['קוד', 'נושא', 'סיבה', 'תחולות', 'הפרש בחשבונית'].map(h => <th key={h} className="px-3 py-2 text-right border-b border-[#d1d9e0]">{h}</th>)}
          </tr></thead>
          <tbody>
            {items.map(u => {
              const pay = u.items.reduce((s, i) => s + i.payment, 0);
              return (
                <tr key={u.code} className="border-b border-[#e6e9ed]">
                  <td className="px-3 py-2 font-mono">{u.code}</td>
                  <td className="px-3 py-2">{u.name ?? '—'}</td>
                  <td className="px-3 py-2 text-xs text-[#636c76]">{u.reason}</td>
                  <td className="px-3 py-2 text-xs">{u.items.map(i => `${shortMonth(i.tachula)}: ${fmtMoney(i.payment)}`).join(' · ')}</td>
                  <td className={`px-3 py-2 font-semibold whitespace-nowrap ${pay < 0 ? 'text-[#cf222e]' : 'text-[#116329]'}`}>{fmtMoney(pay)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ─── Word export ─────────────────────────────────────────── */

function exportToWord(r: AuditResult, userName: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const itemHtml = (t: AuditTopic, it: AuditItem) => {
    const rows = it.rows.filter(x => x.has_diff);
    const head = ['תת נושא', 'מוסד', ...it.compared.flatMap(f => [`${label(f)} נוכחי`, 'קודם', 'הפרש'])].map(h => `<th>${esc(h)}</th>`).join('');
    const body = rows.map(x => `<tr><td>${esc(x.subtopic || '—')}</td><td>${esc(x.institution || '—')}</td>${it.compared.map(f => {
      const c = x.values[f];
      return c ? `<td>${fmtNum(c.curr)}</td><td>${fmtNum(c.prev)}</td><td class="${c.diff < 0 ? 'neg' : 'pos'}">${fmtDiff(c.diff)}</td>` : '<td></td><td></td><td></td>';
    }).join('')}</tr>`).join('');
    return `<p class="item">${KIND[it.kind].label} · תחולה ${fmtMonth(it.tachula)} · ${it.compare_month ? `מול חישוב ${shortMonth(it.compare_month)}, תחולה ${shortMonth(it.compare_tachula)}` : 'אין חודש השוואה'} · הפרש בחשבונית ${fmtMoney(it.payment)}</p>
${it.note ? `<p class="note">${esc(it.note)}</p>` : ''}${rows.length ? `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` : ''}`;
  };
  const section = (title: string, topics: AuditTopic[]) => {
    const withDiff = topics.filter(t => t.has_diff);
    if (!withDiff.length) return '';
    return `<h2>${title}</h2>${withDiff.map(t => `<h3>נושא ${t.code}${t.name ? ' — ' + esc(t.name) : ''} (${t.collection}${t.mapped_by === 'guide' ? ', שויך לפי אוגדן המשרד' : ''})</h3>${t.items.filter(i => i.has_diff).map(i => itemHtml(t, i)).join('')}`).join('')}`;
  };
  const unmapped = r.unmapped.length ? `<h2>נושאים ללא קובץ מפורט</h2><table><thead><tr><th>קוד</th><th>נושא</th><th>סיבה</th><th>הפרש בחשבונית</th></tr></thead><tbody>${r.unmapped.map(u => `<tr><td>${u.code}</td><td>${esc(u.name ?? '')}</td><td>${esc(u.reason)}</td><td>${fmtMoney(u.items.reduce((s, i) => s + i.payment, 0))}</td></tr>`).join('')}</tbody></table>` : '';
  const html = `<!DOCTYPE html><html dir="rtl" lang="he"><head><meta charset="UTF-8"><style>
body{font-family:Arial,sans-serif;direction:rtl;margin:36px 28px;color:#1f2328;font-size:12px}
h1{font-size:20px;color:#0969da;border-bottom:3px solid #0969da;padding-bottom:6px}
h2{font-size:16px;margin-top:24px;border-right:4px solid #0969da;padding-right:8px}
h3{font-size:13px;background:#f0f3f6;padding:6px 10px;margin:16px 0 6px}
.item{color:#636c76;margin:6px 0}.note{color:#9a6700}
table{border-collapse:collapse;width:100%;margin-bottom:10px}th{background:#0969da;color:#fff;padding:4px 6px;font-size:11px}
td{border:1px solid #d1d9e0;padding:3px 6px;font-size:11px}.neg{color:#cf222e;font-weight:bold}.pos{color:#116329;font-weight:bold}
</style></head><body>
<h1>דוח בקרה — ${fmtMonth(r.calc_month)}</h1>
<p>הופק ${new Date().toLocaleDateString('he-IL')}${userName ? ` ע"י ${esc(userName)}` : ''} · סה"כ הפרש בחשבוניות ${fmtMoney(r.invoice_total)}</p>
${section('בקרה 1 — שוטף', r.control1)}${section('בקרה 2 — הפרשים', r.control2)}${section('נושאים חדשים', r.new_topics)}${unmapped}
</body></html>`;
  const blob = new Blob(['\ufeff' + html], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `דוח_בקרה_${r.calc_month}.doc` });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ─── Page ────────────────────────────────────────────────── */

export default function AuditPage() {
  const { data: session } = useSession();
  const userName = session?.user?.firstName ? `${session.user.firstName} ${session.user.lastName ?? ''}`.trim() : session?.user?.name ?? '';

  const [months, setMonths] = useState<string[]>([]);
  const [calcMonth, setCalcMonth] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AuditResult | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [showClean, setShowClean] = useState(false);

  useEffect(() => {
    fetch('/api/noseme/audit').then(r => r.json()).then(d => {
      if (d.ok && d.months?.length) { setMonths(d.months); setCalcMonth(d.months[0]); }
    }).catch(() => {});
  }, []);

  const run = async () => {
    if (!calcMonth) return;
    setLoading(true); setError(''); setResult(null);
    try {
      const d = await fetch(`/api/noseme/audit?calc_month=${calcMonth}`, { cache: 'no-store' }).then(r => r.json());
      if (!d.ok) throw new Error(d.error ?? 'שגיאה בהפקת הדוח');
      setResult(d);
      setExpanded(new Set());
    } catch (e) { setError(e instanceof Error ? e.message : 'שגיאת רשת'); }
    finally { setLoading(false); }
  };

  const toggle = useCallback((k: string) => setExpanded(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; }), []);
  const allKeys = useMemo(() => !result ? [] : [
    ...result.control1.map(t => `בקרה 1 — שוטף${t.code}`),
    ...result.control2.map(t => `בקרה 2 — הפרשים${t.code}`),
    ...result.new_topics.map(t => `נושאים חדשים${t.code}`),
  ], [result]);

  const stat = (topics: AuditTopic[]) => `${topics.filter(t => t.has_diff).length}/${topics.length}`;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[#1f2328] mb-1">דוח בקרה</h1>
        <p className="text-[#636c76] text-sm">כל הסכומים בחשבוניות של חודש החישוב, מול הקבצים המפורטים. המערכת מציגה הפרשים לבדיקה — היא לא קובעת מה תקין.</p>
      </div>

      <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-wrap gap-4 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold text-[#636c76]">חודש חישוב</label>
          <select value={calcMonth} onChange={e => setCalcMonth(e.target.value)}
            className="border border-[#d1d9e0] rounded-lg px-3 py-2 text-sm bg-white min-w-[180px] focus:outline-none focus:border-[#0969da]">
            {months.length === 0 && <option value="">טוען...</option>}
            {months.map(m => <option key={m} value={m}>{fmtMonth(m)}</option>)}
          </select>
        </div>
        <button onClick={run} disabled={loading || !calcMonth}
          className="px-5 py-2 bg-[#0969da] text-white rounded-lg text-sm font-semibold hover:bg-[#0550ae] disabled:opacity-60">
          {loading ? '⏳ מפיק... (עד חצי דקה)' : '▶ הפק דוח'}
        </button>
        {result && (
          <div className="flex gap-3 items-center flex-wrap mr-auto text-xs text-[#636c76]">
            <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={onlyDiff} onChange={e => setOnlyDiff(e.target.checked)} className="accent-[#0969da]" />רק שורות עם הפרש</label>
            <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={showClean} onChange={e => setShowClean(e.target.checked)} className="accent-[#0969da]" />הצג נושאים ללא הפרש</label>
            <button onClick={() => setExpanded(new Set(allKeys))} className="px-2.5 py-1 rounded-lg border border-[#d1d9e0] hover:bg-[#f0f3f6]">פתח הכל</button>
            <button onClick={() => setExpanded(new Set())} className="px-2.5 py-1 rounded-lg border border-[#d1d9e0] hover:bg-[#f0f3f6]">סגור הכל</button>
            <button onClick={() => exportToWord(result, userName)} className="px-3 py-1.5 text-sm rounded-lg border border-[#0969da] text-[#0969da] hover:bg-[#ddf4ff] font-medium">📄 יצוא לוורד</button>
          </div>
        )}
      </div>

      {error && <div className="bg-[#ffebe9] border border-[#f97583] rounded-xl px-4 py-3 text-[#cf222e] text-sm">{error}</div>}

      {result && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { l: 'הפרש בחשבוניות', v: fmtMoney(result.invoice_total) },
              { l: 'בקרה 1 — שוטף (עם הפרש)', v: stat(result.control1) },
              { l: 'בקרה 2 — הפרשים (עם הפרש)', v: stat(result.control2) },
              { l: 'נושאים חדשים', v: String(result.new_topics.length) },
              { l: 'ללא קובץ מפורט', v: String(result.unmapped.length) },
            ].map(s => (
              <div key={s.l} className="bg-white border border-[#d1d9e0] rounded-xl px-4 py-3">
                <p className="text-xs text-[#636c76]">{s.l}</p>
                <p className="text-xl font-bold text-[#1f2328] mt-1">{s.v}</p>
              </div>
            ))}
          </div>

          <Section title="בקרה 1 — שוטף" hint="תחולה = חודש החישוב · כמות בלבד, מול השוטף של החודש האחרון ששולם"
            topics={result.control1} expanded={expanded} toggle={toggle} onlyDiff={onlyDiff} showClean={showClean} />
          <Section title="בקרה 2 — הפרשים" hint="תחולה קודמת · שולם > 0: השוואה מלאה מול אותה תחולה · שולם = 0: כמויות מול השוטף האחרון"
            topics={result.control2} expanded={expanded} toggle={toggle} onlyDiff={onlyDiff} showClean={showClean} />
          <Section title="נושאים חדשים" hint="אין חודש קודם להשוואה — מוצגים הנתונים הנוכחיים"
            topics={result.new_topics} expanded={expanded} toggle={toggle} onlyDiff={false} showClean={true} />
          <UnmappedSection items={result.unmapped} />
        </>
      )}
    </div>
  );
}
