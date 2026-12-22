'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Balancing rows (שורות איזון) of a calculation month: topics that did not match the invoice,
 * suggested rows for institutions missing from the detail file, and permanent rows the user added.
 * Every row needs an explanation document. The server enforces the cap (never more than the invoice).
 */

interface UserRef { email: string; name: string }

interface BalancingRowView {
  _id: string;
  סמל_מוסד: string;
  שם_מוסד: string;
  סכום: number;
  seif_override: string | null;
  default_seif: string | null;
  mosad_known: boolean;
  reason: string;
  from_suggestion: boolean;
  document: { filename: string; size: number };
  created_at: string;
  created_by: UserRef;
  updated_at?: string;
  updated_by?: UserRef;
}

interface Suggestion {
  סמל_מוסד: string;
  שם_מוסד: string;
  סכום: number;
  prev_calc_month: string;
  prev_amount: number;
  source: string;
}

interface TopicGap {
  key: string;
  קוד_נושא: string;
  שם_נושא: string;
  direction: 'חובה' | 'זכות';
  חודש_תחולה: string;
  invoice: number;
  base: number;
  yadani: number;
  balancing: number;
  sourceName: string;
  remaining: number;
  max_balancing: number;
  status: 'open' | 'balanced' | 'conflict';
  suggestions: Suggestion[];
  rows: BalancingRowView[];
}

interface FormState {
  gap: TopicGap;
  editId: string | null;
  mosadCode: string;
  mosadName: string;
  amount: string;
  seifOverride: string;
  reason: string;
  fromSuggestion: boolean;
  file: File | null;
  currentFile: string | null;
}

function money(n: number): string {
  return n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ym(value: string): string {
  const [y, m] = value.split('-');
  return `${m}/${y}`;
}

/** How a signed amount lands in the command, same rule as the run. */
function commandSide(direction: 'חובה' | 'זכות', amount: number): string {
  return direction === 'חובה' ? `חובה ${money(amount * -1)}` : `זכות ${money(amount)}`;
}

const STATUS: Record<TopicGap['status'], { label: string; cls: string }> = {
  open:     { label: 'לא נכלל בפקודה', cls: 'bg-[#ffebe9] text-[#cf222e] border-[#ff8182]' },
  conflict: { label: 'שורות האיזון לא מאזנות — נדרשת החלטה', cls: 'bg-[#fff8c5] text-[#9a6700] border-[#d4a72c]' },
  balanced: { label: 'מאוזן עם שורות איזון', cls: 'bg-[#dafbe1] text-[#1a7f37] border-[#4ac26b]' },
};

const btn = 'px-3 py-1.5 text-sm rounded-lg border transition-colors disabled:opacity-50';
const btnPrimary = `${btn} bg-[#1f883d] hover:bg-[#1a7f37] border-[#1f883d] text-white`;
const btnSecondary = `${btn} bg-[#f0f3f6] hover:bg-[#e2e7ec] border-[#d1d9e0] text-[#1f2328]`;
const inputCls = 'w-full bg-white border border-[#d1d9e0] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#0969da]';

export default function BalancingPanel({
  calcMonth, onRerun, rerunning,
}: { calcMonth: string; onRerun: () => void; rerunning: boolean }) {
  const [gaps, setGaps] = useState<TopicGap[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [mosdot, setMosdot] = useState<{ code: string; name: string }[]>([]);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    if (!calcMonth) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/balancing?calc_month=${encodeURIComponent(calcMonth)}`);
      const data = await res.json() as { ok: boolean; gaps?: TopicGap[]; error?: string };
      if (data.ok) setGaps(data.gaps ?? []);
      else setError(data.error ?? 'שגיאה בטעינה');
    } catch {
      setError('שגיאת רשת');
    } finally {
      setLoading(false);
    }
  }, [calcMonth]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    fetch('/api/mosdot')
      .then((r) => r.json())
      .then((d: { mosdot?: { code: unknown; name?: unknown }[] }) =>
        setMosdot((d.mosdot ?? []).map((m) => ({ code: String(m.code), name: String(m.name ?? '') }))))
      .catch(() => {});
  }, []);

  const mosdotByCode = useMemo(() => new Map(mosdot.map((m) => [m.code, m.name])), [mosdot]);

  const openNew = (gap: TopicGap, s?: Suggestion) => {
    setFormError('');
    setForm({
      gap,
      editId: null,
      mosadCode: s?.סמל_מוסד ?? '',
      mosadName: s?.שם_מוסד ?? '',
      amount: s ? String(s.סכום) : String(gap.remaining || ''),
      seifOverride: '',
      reason: s
        ? `המוסד ${s.שם_מוסד} (${s.סמל_מוסד}) קיבל ${money(s.prev_amount)} בחודש חישוב ${ym(s.prev_calc_month)} ואינו מופיע בקובץ ${s.source} של חודש החישוב הנוכחי. משרד החינוך קיזז את הסכום בחשבונית.`
        : '',
      fromSuggestion: !!s,
      file: null,
      currentFile: null,
    });
  };

  const openEdit = (gap: TopicGap, r: BalancingRowView) => {
    setFormError('');
    setForm({
      gap,
      editId: r._id,
      mosadCode: r.סמל_מוסד,
      mosadName: r.שם_מוסד,
      amount: String(r.סכום),
      seifOverride: r.seif_override ?? '',
      reason: r.reason,
      fromSuggestion: r.from_suggestion,
      file: null,
      currentFile: r.document?.filename ?? null,
    });
  };

  const save = async () => {
    if (!form) return;
    if (!form.editId && !form.file) { setFormError('חובה לצרף מסמך הסבר'); return; }
    setSaving(true);
    setFormError('');
    const fd = new FormData();
    fd.set('calc_month', calcMonth);
    fd.set('code', form.gap.קוד_נושא);
    fd.set('tchula', form.gap.חודש_תחולה);
    fd.set('mosad_code', form.mosadCode.trim());
    fd.set('mosad_name', form.mosadName.trim());
    fd.set('amount', form.amount.trim());
    fd.set('seif_override', form.seifOverride.trim());
    fd.set('reason', form.reason.trim());
    fd.set('from_suggestion', String(form.fromSuggestion));
    if (form.file) fd.set('file', form.file);
    try {
      const res = await fetch(form.editId ? `/api/balancing/${form.editId}` : '/api/balancing', {
        method: form.editId ? 'PUT' : 'POST',
        body: fd,
      });
      const data = await res.json() as { ok: boolean; error?: string };
      if (!data.ok) { setFormError(data.error ?? 'שגיאה בשמירה'); return; }
      setForm(null);
      setDirty(true);
      await load();
    } catch {
      setFormError('שגיאת רשת');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r: BalancingRowView) => {
    if (!confirm(`למחוק את שורת האיזון של ${r.שם_מוסד || r.סמל_מוסד} (${money(r.סכום)})? השורה תצא מהפקודה; המסמך נשמר לתיעוד.`)) return;
    try {
      const res = await fetch(`/api/balancing/${r._id}`, { method: 'DELETE' });
      const data = await res.json() as { ok: boolean; error?: string };
      if (!data.ok) { setError(data.error ?? 'שגיאה במחיקה'); return; }
      setDirty(true);
      await load();
    } catch {
      setError('שגיאת רשת');
    }
  };

  if (!calcMonth) {
    return <p className="text-sm text-[#636c76]">יש לבחור חודש חישוב.</p>;
  }

  const amountNum = Number(form?.amount.replace(/,/g, '') ?? '');
  const otherRowsSum = form
    ? form.gap.rows.filter((r) => r._id !== form.editId).reduce((s, r) => s + r.סכום, 0)
    : 0;
  const allowedForRow = form ? form.gap.max_balancing - otherRowsSum : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="text-sm text-[#636c76] max-w-3xl">
          נושאים שלא נכללו בפקודה כי הסכום בחשבונית לא תואם לקבצי הפירוט. אפשר להוסיף שורת איזון קבועה
          לכל מוסד, עם מסמך הסבר. שורות האיזון נכללות בכל הרצה של חודש {ym(calcMonth)}.
          סכום שורות האיזון לעולם לא עולה על ההפרש מול קובץ החשבוניות.
        </div>
        <div className="flex gap-2 shrink-0">
          <button className={btnSecondary} onClick={load} disabled={loading}>{loading ? 'טוען...' : 'רענן'}</button>
          <button className={btnPrimary} onClick={onRerun} disabled={rerunning}>
            {rerunning ? 'מעבד...' : 'הפק פקודה מחדש'}
          </button>
        </div>
      </div>

      {dirty && (
        <div className="text-sm bg-[#ddf4ff] border border-[#54aeff] text-[#0969da] rounded-lg px-4 py-2">
          שורות האיזון עודכנו. כדי שייכנסו לפקודה יש להפיק אותה מחדש.
        </div>
      )}
      {error && <p className="text-sm text-[#cf222e]">{error}</p>}
      {!loading && gaps.length === 0 && !error && (
        <p className="text-sm text-[#1a7f37]">כל נושאי המוסדות של החודש תואמים לחשבונית. אין שורות איזון.</p>
      )}

      {gaps.map((g) => (
        <div key={g.key} className="border border-[#d1d9e0] rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#f6f8fa] border-b border-[#d1d9e0]">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-[#1f2328]">{g.שם_נושא} ({g.קוד_נושא})</span>
              <span className="text-sm text-[#636c76]">תחולה {ym(g.חודש_תחולה)}</span>
              <span className="text-xs text-[#636c76]">נושא {g.direction}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full border ${STATUS[g.status].cls}`}>{STATUS[g.status].label}</span>
            </div>
            <button className={btnSecondary} onClick={() => openNew(g)}>+ הוסף שורת איזון</button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 px-4 py-3 text-sm">
            {[
              ['חשבונית', g.invoice],
              [`פירוט (${g.sourceName})`, g.base],
              ['ידניים', g.yadani],
              ['שורות איזון', g.balancing],
              ['נותר לסגור', g.remaining],
            ].map(([label, v]) => (
              <div key={String(label)}>
                <p className="text-xs text-[#636c76]">{label}</p>
                <p className={`font-mono ${label === 'נותר לסגור' && Math.abs(Number(v)) > 0.005 ? 'text-[#cf222e] font-bold' : 'text-[#1f2328]'}`}>
                  {money(Number(v))}
                </p>
              </div>
            ))}
          </div>

          {g.suggestions.length > 0 && (
            <div className="px-4 pb-3">
              <p className="text-xs font-semibold text-[#9a6700] mb-1">הצעות — מוסדות שקיבלו בחודש קודם וחסרים בקובץ הנוכחי</p>
              {g.suggestions.map((s) => (
                <div key={s.סמל_מוסד} className="flex flex-wrap items-center justify-between gap-2 bg-[#fff8c5] border border-[#d4a72c] rounded-lg px-3 py-2 mb-1 text-sm">
                  <span>
                    {s.שם_מוסד} ({s.סמל_מוסד}) — קיבל {money(s.prev_amount)} בחודש חישוב {ym(s.prev_calc_month)}.
                    {' '}שורת איזון מוצעת: <b className="font-mono">{money(s.סכום)}</b> ({commandSide(g.direction, s.סכום)})
                  </span>
                  <button className={btnSecondary} onClick={() => openNew(g, s)}>קבל הצעה</button>
                </div>
              ))}
            </div>
          )}

          {g.rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-t border-[#d1d9e0]">
                <thead className="bg-[#f0f3f6] text-xs text-[#636c76]">
                  <tr>
                    {['מוסד', 'סכום', 'בפקודה', 'סעיף', 'הסבר', 'מסמך', 'עודכן', ''].map((h) => (
                      <th key={h} className="text-right px-3 py-2 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r._id} className="border-t border-[#d1d9e0] align-top">
                      <td className="px-3 py-2">{r.שם_מוסד} ({r.סמל_מוסד}){!r.mosad_known && <span className="block text-xs text-[#9a6700]">לא בטבלת מוסדות</span>}</td>
                      <td className="px-3 py-2 font-mono">{money(r.סכום)}</td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{commandSide(g.direction, r.סכום)}</td>
                      <td className="px-3 py-2 font-mono">
                        {r.seif_override
                          ? <>{r.seif_override} <span className="text-xs text-[#636c76]">(ידני)</span></>
                          : (r.default_seif ?? <span className="text-[#cf222e]">חסר — יש לבחור</span>)}
                      </td>
                      <td className="px-3 py-2 max-w-md whitespace-pre-wrap">{r.reason}</td>
                      <td className="px-3 py-2">
                        <a className="text-[#0969da] hover:underline" href={`/api/balancing/${r._id}/document`} target="_blank" rel="noreferrer">
                          {r.document?.filename ?? 'מסמך'}
                        </a>
                      </td>
                      <td className="px-3 py-2 text-xs text-[#636c76] whitespace-nowrap">
                        {(r.updated_by ?? r.created_by)?.name}<br />
                        {new Date(r.updated_at ?? r.created_at).toLocaleString('he-IL')}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <button className="text-[#0969da] hover:underline ml-3" onClick={() => openEdit(g, r)}>עריכה</button>
                        <button className="text-[#cf222e] hover:underline" onClick={() => remove(r)}>מחיקה</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}

      {form && (
        <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={() => !saving && setForm(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-[#1f2328]">
              {form.editId ? 'עריכת שורת איזון' : 'שורת איזון חדשה'} — {form.gap.שם_נושא} ({form.gap.קוד_נושא}), תחולה {ym(form.gap.חודש_תחולה)}
            </h3>
            <p className="text-xs text-[#636c76]">
              מותר לשורה הזו עד <b className="font-mono">{money(allowedForRow)}</b> (ההפרש מול החשבונית פחות שורות האיזון האחרות).
            </p>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">
                <span className="block text-[#636c76] mb-1">סמל מוסד</span>
                <input
                  className={inputCls}
                  list="balancing-mosdot"
                  value={form.mosadCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setForm({ ...form, mosadCode: code, mosadName: mosdotByCode.get(code) ?? form.mosadName });
                  }}
                />
                <datalist id="balancing-mosdot">
                  {mosdot.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
                </datalist>
              </label>
              <label className="text-sm">
                <span className="block text-[#636c76] mb-1">שם מוסד</span>
                <input className={inputCls} value={form.mosadName} onChange={(e) => setForm({ ...form, mosadName: e.target.value })} />
              </label>
              <label className="text-sm">
                <span className="block text-[#636c76] mb-1">סכום (כמו הפרש בקובץ הפירוט)</span>
                <input className={inputCls + ' font-mono'} dir="ltr" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                {!isNaN(amountNum) && form.amount.trim() !== '' && (
                  <span className="block text-xs text-[#636c76] mt-1">בפקודה: {commandSide(form.gap.direction, amountNum)}</span>
                )}
              </label>
              <label className="text-sm">
                <span className="block text-[#636c76] mb-1">סעיף (ריק = סעיף המוסד)</span>
                <input className={inputCls + ' font-mono'} dir="ltr" value={form.seifOverride} onChange={(e) => setForm({ ...form, seifOverride: e.target.value })} />
              </label>
            </div>

            <label className="text-sm block">
              <span className="block text-[#636c76] mb-1">הסבר</span>
              <textarea className={inputCls} rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </label>

            <label className="text-sm block">
              <span className="block text-[#636c76] mb-1">
                מסמך הסבר {form.editId ? '(השאר ריק כדי לשמור את הקיים)' : '(חובה)'}
              </span>
              <input type="file" className="text-sm" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />
              {form.currentFile && !form.file && <span className="block text-xs text-[#636c76] mt-1">קיים: {form.currentFile}</span>}
            </label>

            {formError && <p className="text-sm text-[#cf222e]">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button className={btnSecondary} onClick={() => setForm(null)} disabled={saving}>ביטול</button>
              <button className={btnPrimary} onClick={save} disabled={saving}>{saving ? 'שומר...' : 'שמור'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
