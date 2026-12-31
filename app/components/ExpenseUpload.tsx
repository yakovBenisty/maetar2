'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { categoryMismatch, parseAmount, type ExpenseNature } from '@/lib/expense-parse';
import { FIELDS, type FieldName } from '@/lib/expense-columns';
import type { ExpenseKind } from '@/app/api/expenses/mappings/route';
import ExpenseImport, { NATURE_LABELS, natureOptions, type UploadedFile } from './ExpenseImport';

export type { ExpenseKind };

const CATEGORIES: Record<ExpenseKind, string[]> = {
  operator_expense: ['שכר', 'רכש', 'חוגים', 'שכר חוגים', 'השתלמויות'],
  rashut_expense: ['שכר סייעות', 'רכש עירייה', 'אבטחה', 'הזנה'],
  reservation: ['שיריונים', 'שיריונים חוגים'],
  parent_payment: ['כספי הורים'],
};
/** בהוצאות יש כמה קטגוריות, ולכן המשתמש בוחר; ברירת מחדל שגויה הייתה מסווגת חשבוניות כשכר. */
const defaultCategory = (kind: ExpenseKind) => (kind === 'reservation' || kind === 'parent_payment' ? CATEGORIES[kind][0] : '');

interface ExpenseEntry {
  _id: string;
  nature: ExpenseNature;
  date: string | null;
  amount: number;
  description: string;
  invoice_number: string;
  tax_id: string;
  tz: string;
  salary_month: string;
  category?: string;
  source: 'file' | 'manual' | 'legacy_opening';
  source_file: string | null;
  upload_batch_id?: string;
  uploaded_by: string;
  uploaded_at: string;
  settled: boolean;
}

interface Props {
  projectId: string;
  kind: ExpenseKind;
  label: string;
  canEdit: boolean;
  isManager: boolean;
  locked: boolean;
  onChanged?: () => void;
}

type Draft = Partial<Record<FieldName | 'category', string>>;

const PAGE = 100;
const money = (n: number) => n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const input = 'border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white';
const link = 'text-[#0969da] hover:underline';
const th = 'px-3 py-2 text-right font-medium text-[#636c76]';
const INPUT_TYPE: Partial<Record<FieldName, string>> = { date: 'date', salary_month: 'month' };

function toDraft(e: ExpenseEntry): Draft {
  return {
    amount: String(e.amount), date: e.date?.slice(0, 10) ?? '', description: e.description, invoice_number: e.invoice_number,
    tax_id: e.tax_id, tz: e.tz, salary_month: e.salary_month, category: e.category ?? '',
  };
}

export default function ExpenseUpload({ projectId, kind, label, canEdit, isManager, locked, onChanged }: Props) {
  const [entries, setEntries] = useState<ExpenseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [category, setCategory] = useState(defaultCategory(kind));
  const [mode, setMode] = useState<'none' | 'import' | 'manual'>('none');
  const [replacing, setReplacing] = useState<UploadedFile | null>(null);
  const [nature, setNature] = useState<ExpenseNature>('invoice');
  const [draft, setDraft] = useState<Draft>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [fileFilter, setFileFilter] = useState('');
  const [canAddGeneral, setCanAddGeneral] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/expenses?project_id=${projectId}&kind=${kind}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'שגיאה בטעינת הרשימה');
      setEntries(data.entries ?? []);
      setCanAddGeneral(data.canAddGeneral === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setLoading(false);
    }
  }, [projectId, kind]);

  useEffect(() => {
    load();
    setCategory(defaultCategory(kind));
    setMode('none'); setReplacing(null); setEditing(null); setFileFilter(''); setLimit(PAGE); setError(''); setSuccess('');
  }, [kind, load]);

  function finish(message: string) {
    setMode('none'); setReplacing(null); setEditing(null); setDraft({}); setFileFilter('');
    setError('');
    setSuccess(message);
    load();
    onChanged?.();
  }

  async function call(url: string, method: string, body?: unknown) {
    setError(''); setSuccess('');
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה');
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
      return null;
    }
  }

  const values = () => ({ ...draft, amount: parseAmount(draft.amount), date: draft.date || null });

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!category.trim()) { setError('יש לבחור קטגוריה (שכר, רכש, חוגים...)'); return; }
    const data = await call('/api/expenses', 'POST', { project_id: projectId, kind, source: 'manual', category, rows: [{ ...values(), nature }] });
    if (!data) return;
    const row = data.summary[0];
    if (row.status === 'invalid') setError(row.error);
    else if (row.status === 'skipped') setError('המסמך כבר קיים ולא נוסף שוב. לתיקון, ערוך את השורה הקיימת.');
    else finish(row.warning ? `השורה נוספה. שים לב: ${row.warning}.` : 'השורה נוספה.');
  }

  async function handleSaveEdit() {
    if (await call('/api/expenses', 'PATCH', { id: editing, ...values() })) finish('השורה עודכנה.');
  }

  async function handleDelete(entry: ExpenseEntry) {
    if (!confirm(`למחוק את השורה בסך ${money(entry.amount)} ₪?`)) return;
    if (await call(`/api/expenses?id=${entry._id}`, 'DELETE')) finish('השורה נמחקה.');
  }

  async function handleDeleteFile(file: { batchId: string; name: string; rows: number; total: number }) {
    if (!confirm(`למחוק את "${file.name}" עם ${file.rows} שורות בסך ${money(file.total)} ₪?`)) return;
    if (await call(`/api/expenses?project_id=${projectId}&batch=${file.batchId}`, 'DELETE')) finish('הקובץ נמחק.');
  }

  const files = [...entries.reduce((map, e) => {
    if (e.source !== 'file' || !e.upload_batch_id) return map;
    const f = map.get(e.upload_batch_id) ?? { batchId: e.upload_batch_id, name: e.source_file ?? 'קובץ', category: e.category ?? '', by: e.uploaded_by, at: e.uploaded_at, rows: 0, total: 0, settled: false };
    f.rows++; f.total += Number(e.amount) || 0; f.settled ||= e.settled;
    return map.set(e.upload_batch_id, f);
  }, new Map<string, UploadedFile & { by: string; at: string; rows: number; total: number; settled: boolean }>()).values()];

  const editable = canEdit && !locked;
  const canTouch = (settled: boolean) => editable && (isManager || !settled);
  const total = entries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const shown = fileFilter ? entries.filter((e) => e.upload_batch_id === fileFilter) : entries;

  const fieldInputs = (n: ExpenseNature) => FIELDS[n].map((f) => (
    <label key={f.name} className="text-xs text-[#636c76]">
      {f.label}{f.required ? ' *' : ''}
      <input
        type={INPUT_TYPE[f.name] ?? 'text'}
        inputMode={f.name === 'amount' ? 'decimal' : undefined}
        value={draft[f.name] ?? ''}
        onChange={(e) => setDraft((d) => ({ ...d, [f.name]: e.target.value }))}
        className={`${input} block w-full text-[#1f2328]`}
      />
    </label>
  ));

  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#1f2328]">{label}</h3>
        <span className="text-sm font-mono text-[#1f2328]">סה&quot;כ: {money(total)} ₪</span>
      </div>

      {error && <div role="alert" className="mb-3 p-2 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-xs text-[#cf222e]">{error}</div>}
      {success && <div role="status" className="mb-3 p-2 bg-[#f0fff4] border border-[#96d6a0] rounded-lg text-xs text-[#1a7f37]">{success}</div>}
      {locked && <p className="text-xs text-[#9a6700] mb-3">הפרויקט נעול — לא ניתן לשנות נתונים.</p>}

      {editable && (
        <div className="flex items-center gap-2 flex-wrap mb-3">
          <button onClick={() => { setReplacing(null); setSuccess(''); setMode(mode === 'import' ? 'none' : 'import'); }} className="px-3 py-1.5 bg-[#0969da] text-white text-xs font-medium rounded-lg hover:bg-[#0860ca]">+ הוסף קובץ</button>
          <button onClick={() => { setDraft({}); setEditing(null); setSuccess(''); setMode(mode === 'manual' ? 'none' : 'manual'); }} className="px-3 py-1.5 border border-[#d1d9e0] text-xs font-medium rounded-lg hover:bg-[#f0f3f6]">+ הוסף שורה</button>
          {mode !== 'none' && (
            <label className="flex items-center gap-1 text-xs text-[#636c76] mr-auto">
              קטגוריה *:
              <input list={`cat-${kind}`} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="בחר או הקלד" className={`${input} w-32`} />
              <datalist id={`cat-${kind}`}>{CATEGORIES[kind].map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          )}
        </div>
      )}

      {editable && mode === 'import' && (
        <ExpenseImport
          key={replacing?.batchId ?? 'new'}
          projectId={projectId} kind={kind} category={category} onCategory={setCategory} canAddGeneral={canAddGeneral} replacing={replacing}
          onDone={finish} onCancel={() => { setMode('none'); setReplacing(null); }}
        />
      )}

      {editable && mode === 'manual' && (
        <form onSubmit={handleAdd} className="mb-4 space-y-2 border border-[#d1d9e0] rounded-lg p-3 bg-[#f6f8fa]">
          <div className="flex gap-2">
            {natureOptions(canAddGeneral).map((n) => (
              <button key={n} type="button" aria-pressed={nature === n} onClick={() => setNature(n)} className={`px-3 py-1 text-xs rounded-lg border ${nature === n ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white text-[#636c76] border-[#d1d9e0]'}`}>{NATURE_LABELS[n]}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{fieldInputs(nature)}</div>
          {categoryMismatch(nature, category) && <p className="text-xs text-[#9a6700]">⚠️ {categoryMismatch(nature, category)}</p>}
          <button type="submit" className="px-3 py-1.5 bg-[#1f883d] text-white text-xs font-medium rounded-lg hover:bg-[#1a7f37]">שמור שורה</button>
        </form>
      )}

      {files.length > 0 && (
        <div className="mb-4 border border-[#d1d9e0] rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#f6f8fa]"><tr><th className={th}>קבצים שנטענו</th><th className={th}>קטגוריה</th><th className={th}>שורות</th><th className={th}>סכום</th><th className={th}>נטען</th><th className={th}></th></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.batchId} className="border-t border-[#f0f3f6]">
                  <td className="px-3 py-1.5">{f.name}</td>
                  <td className="px-3 py-1.5 text-[#636c76]">{f.category}</td>
                  <td className="px-3 py-1.5">{f.rows}</td>
                  <td className="px-3 py-1.5 font-mono">{money(f.total)}</td>
                  <td className="px-3 py-1.5 text-[#636c76]">{new Date(f.at).toLocaleDateString('he-IL')} · {f.by}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap space-x-2 space-x-reverse">
                    <button className={link} onClick={() => { setFileFilter(fileFilter === f.batchId ? '' : f.batchId); setLimit(PAGE); }}>{fileFilter === f.batchId ? 'הצג הכל' : 'הצג שורות'}</button>
                    {canTouch(f.settled) ? (
                      <>
                        <button className={link} onClick={() => { setReplacing(f); setSuccess(''); setCategory(f.category); setMode('import'); }}>החלף</button>
                        <button className="text-[#cf222e] hover:underline" onClick={() => handleDeleteFile(f)}>מחק</button>
                      </>
                    ) : f.settled && <span className="text-[#636c76]">נכלל בהודעת חיוב</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="border border-[#d1d9e0] rounded-lg overflow-auto max-h-[28rem]">
        {loading ? (
          <div className="p-4 text-center text-xs text-[#636c76]">טוען...</div>
        ) : shown.length === 0 ? (
          <div className="p-4 text-center text-xs text-[#636c76]">אין רשומות עדיין</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[#f6f8fa]">
              <tr className="border-b border-[#d1d9e0]">
                <th className={th}>קטגוריה</th><th className={th}>תאריך / חודש</th><th className={th}>סכום</th><th className={th}>פרוט</th><th className={th}>מזהה</th><th className={th}>מקור</th><th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((e) => (
                <Fragment key={e._id}>
                  <tr className="border-b border-[#f0f3f6] hover:bg-[#f6f8fa]">
                    <td className="px-3 py-1.5 text-[#636c76]">{e.source === 'legacy_opening' ? 'יתרת פתיחה' : e.category || NATURE_LABELS[e.nature]}</td>
                    <td className="px-3 py-1.5 text-[#636c76]">{e.nature === 'salary' ? e.salary_month : e.date ? new Date(e.date).toLocaleDateString('he-IL') : ''}</td>
                    <td className="px-3 py-1.5 font-mono text-[#1f2328]">{money(Number(e.amount) || 0)}</td>
                    <td className="px-3 py-1.5 text-[#1f2328]">{e.description}</td>
                    <td className="px-3 py-1.5 text-[#636c76]">
                      {e.source === 'legacy_opening' || e.nature === 'other' ? '—' : e.nature === 'salary' ? `ת.ז ${e.tz}` : `${e.invoice_number}${e.tax_id ? ` · ספק ${e.tax_id}` : ''}`}
                    </td>
                    <td className="px-3 py-1.5 text-[#636c76]">{e.source === 'manual' ? 'ידני' : e.source === 'legacy_opening' ? 'גיליון ההתחשבנות' : e.source_file ?? 'קובץ'}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap space-x-2 space-x-reverse">
                      {canTouch(e.settled) ? (
                        <>
                          {(canAddGeneral || (e.nature !== 'other' && e.source !== 'legacy_opening')) && <button className={link} onClick={() => { setMode('none'); setDraft(toDraft(e)); setEditing(editing === e._id ? null : e._id); }}>ערוך</button>}
                          <button className="text-[#cf222e] hover:underline" onClick={() => handleDelete(e)}>מחק</button>
                        </>
                      ) : e.settled && <span className="text-[#636c76]">בהודעת חיוב</span>}
                    </td>
                  </tr>
                  {editing === e._id && (
                    <tr className="bg-[#fff8c5]">
                      <td colSpan={7} className="px-3 py-2">
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                          {fieldInputs(e.nature)}
                          <label className="text-xs text-[#636c76]">קטגוריה
                            <input list={`cat-${kind}-edit`} value={draft.category ?? ''} onChange={(ev) => setDraft((d) => ({ ...d, category: ev.target.value }))} className={`${input} block w-full text-[#1f2328]`} />
                            <datalist id={`cat-${kind}-edit`}>{CATEGORIES[kind].map((c) => <option key={c} value={c} />)}</datalist>
                          </label>
                          <div className="flex gap-2">
                            <button onClick={handleSaveEdit} className="text-xs text-[#1a7f37] hover:underline">שמור</button>
                            <button onClick={() => setEditing(null)} className="text-xs text-[#636c76] hover:underline">ביטול</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {shown.length > limit && (
          <button onClick={() => setLimit((l) => l + PAGE)} className="w-full py-2 text-xs text-[#0969da] hover:bg-[#f6f8fa]">הצג עוד ({shown.length - limit} נוספות)</button>
        )}
      </div>
    </div>
  );
}
