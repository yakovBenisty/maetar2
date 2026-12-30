'use client';

import { useEffect, useState, useCallback } from 'react';
import { parseAmount, parseDate, parseMonth, parsePasted, toTable, type ExpenseNature, type ParsedTable } from '@/lib/expense-parse';

export type ExpenseKind = 'operator_expense' | 'rashut_expense' | 'reservation' | 'parent_payment';

const NATURE_LABELS: Record<ExpenseNature, string> = { invoice: 'חשבונית / הזמנה', salary: 'שכר', other: 'כללי (סכום ופרוט)' };
const NATURE_HINTS: Record<ExpenseNature, string> = {
  invoice: 'מזהה המסמך: מספר חשבונית או הזמנה + מספר ספק/ח.פ. כמה שורות של אותה חשבונית נטענות כולן.',
  salary: 'מזהה המסמך: ת.ז + חודש שכר. כל סעיפי השכר של אותו עובד באותו חודש נטענים.',
  other: 'לשורות בלי מספר מסמך: סכום מרוכז, כספי הורים, אבטחה.',
};
/** בהוצאות יש כמה קטגוריות, ולכן המשתמש בוחר; ברירת מחדל שגויה הייתה מסווגת חשבוניות כשכר. */
const defaultCategory = (kind: ExpenseKind) => (kind === 'reservation' || kind === 'parent_payment' ? CATEGORIES[kind][0] : '');
const CATEGORIES: Record<ExpenseKind, string[]> = {
  operator_expense: ['שכר', 'רכש', 'חוגים', 'שכר חוגים', 'השתלמויות'],
  rashut_expense: ['שכר סייעות', 'רכש עירייה', 'אבטחה', 'הזנה'],
  reservation: ['שיריונים', 'שיריונים חוגים'],
  parent_payment: ['כספי הורים'],
};

interface MappingDoc {
  _id: string;
  kind: ExpenseKind;
  label: string;
  nature: ExpenseNature;
  amount_column: string;
  description_column: string;
  date_column: string;
  invoice_number_column: string;
  tax_id_column: string;
  tz_column: string;
  salary_month_column: string;
  category?: string;
}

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
  uploaded_by: string;
  uploaded_at: string;
}

interface Props {
  projectId: string;
  kind: ExpenseKind;
  label: string;
  canEdit: boolean;
  locked: boolean;
  onChanged?: () => void;
}

const NONE = '__none__';

export default function ExpenseUpload({ projectId, kind, label, canEdit, locked, onChanged }: Props) {
  const [entries, setEntries] = useState<ExpenseEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [mappings, setMappings] = useState<MappingDoc[]>([]);
  const [selectedMappingId, setSelectedMappingId] = useState('');

  const [nature, setNature] = useState<ExpenseNature>('invoice');
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Record<string, unknown>[]>([]);
  const [fileName, setFileName] = useState('');
  const [dateCol, setDateCol] = useState('');
  const [amountCol, setAmountCol] = useState('');
  const [descCol, setDescCol] = useState('');
  const [invoiceNumCol, setInvoiceNumCol] = useState('');
  const [taxIdCol, setTaxIdCol] = useState('');
  const [tzCol, setTzCol] = useState('');
  const [salaryMonthCol, setSalaryMonthCol] = useState('');
  const [mappingLabel, setMappingLabel] = useState('');
  const [strategy, setStrategy] = useState<'skip' | 'replace' | 'replace_all'>('skip');
  const [category, setCategory] = useState(defaultCategory(kind));
  const [sheets, setSheets] = useState<{ name: string; table: ParsedTable }[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualNature, setManualNature] = useState<ExpenseNature>('invoice');
  const [manualDate, setManualDate] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualInvoiceNum, setManualInvoiceNum] = useState('');
  const [manualTaxId, setManualTaxId] = useState('');
  const [manualTz, setManualTz] = useState('');
  const [manualSalaryMonth, setManualSalaryMonth] = useState('');

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/expenses?project_id=${projectId}&kind=${kind}`);
      const data = await res.json();
      setEntries(data.entries ?? []);
    } catch {
      /* noop */
    } finally {
      setLoading(false);
    }
  }, [projectId, kind]);

  const loadMappings = useCallback(async () => {
    const res = await fetch(`/api/expenses/mappings?kind=${kind}`);
    const data = await res.json();
    setMappings(data.mappings ?? []);
  }, [kind]);

  useEffect(() => {
    loadEntries();
    loadMappings();
    setCategory(defaultCategory(kind));
    setParsedRows([]); setHeaders([]); setFileName(''); setSheets([]);
  }, [kind, loadEntries, loadMappings]);

  function applyMapping(m: MappingDoc) {
    setSelectedMappingId(m._id);
    setNature(m.nature);
    if (m.category) setCategory(m.category);
    setDateCol(m.date_column || '');
    setAmountCol(m.amount_column || '');
    setDescCol(m.description_column || '');
    setInvoiceNumCol(m.invoice_number_column || '');
    setTaxIdCol(m.tax_id_column || '');
    setTzCol(m.tz_column || '');
    setSalaryMonthCol(m.salary_month_column || '');
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError('');
    setSuccess('');

    e.target.value = ''; // מאפשר לבחור שוב את אותו קובץ
    try {
      const XLSX = await import('xlsx');
      const wb = file.name.toLowerCase().endsWith('.csv')
        ? XLSX.read(await file.text(), { type: 'string', raw: true })
        : XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const tables = wb.SheetNames
        .map((name) => ({ name, table: toTable(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '' })) }))
        .filter((t) => t.table.rows.length > 0);
      if (tables.length === 0) throw new Error('לא נמצאו שורות בקובץ');
      setSheets(tables);
      showTable(tables[0].table);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בקריאת הקובץ');
    }
  }

  /** טוען טבלה למסך; עמודה שנבחרה קודם ואינה קיימת בטבלה החדשה מתאפסת. */
  function showTable(table: ParsedTable) {
    setParsedRows(table.rows);
    setHeaders(table.headers);
    const keep = (v: string) => (table.headers.includes(v) ? v : '');
    setDateCol(keep); setAmountCol(keep); setDescCol(keep); setInvoiceNumCol(keep);
    setTaxIdCol(keep); setTzCol(keep); setSalaryMonthCol(keep);
  }

  function handlePaste() {
    const table = parsePasted(pasteText);
    if (table.rows.length === 0) { setError('לא נמצאו שורות. יש להעתיק מהגיליון כולל שורת הכותרת.'); return; }
    setError(''); setSuccess('');
    setSheets([]);
    setFileName('הדבקה מגיליון');
    showTable(table);
    setPasteText(''); setPasteOpen(false);
  }

  async function handleUpload() {
    if (!amountCol) {
      setError('יש לבחור עמודת סכום');
      return;
    }
    if (nature === 'salary' && (!tzCol || !salaryMonthCol)) {
      setError('במיפוי שכר יש לבחור עמודת ת.ז ועמודת חודש שכר');
      return;
    }
    if (nature === 'invoice' && (!invoiceNumCol || !taxIdCol || !dateCol)) {
      setError('במיפוי חשבונית יש לבחור עמודת מספר חשבונית, עמודת ח.פ/ת.ז ועמודת תאריך');
      return;
    }
    if (nature === 'other' && !descCol) {
      setError('במיפוי כללי יש לבחור עמודת פרוט');
      return;
    }
    if (!category.trim()) { setError('יש לבחור קטגוריה (שכר, רכש, חוגים...)'); return; }
    if (strategy === 'replace_all') {
      if (!confirm(`כל השורות הקיימות בקטגוריה "${category}" יימחקו ויוחלפו ב-${parsedRows.length} השורות החדשות. להמשיך?`)) return;
    }
    setUploading(true);
    setError('');
    setSuccess('');
    try {
      if (saveTemplate && mappingLabel) {
        await fetch('/api/expenses/mappings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            _id: selectedMappingId || undefined,
            kind,
            label: mappingLabel,
            nature,
            category,
            date_column: dateCol,
            amount_column: amountCol,
            description_column: descCol,
            invoice_number_column: invoiceNumCol,
            tax_id_column: taxIdCol,
            tz_column: tzCol,
            salary_month_column: salaryMonthCol,
          }),
        });
        loadMappings();
      }

      const rows = parsedRows.map((row) => ({
        nature,
        date: nature !== 'salary' && dateCol ? parseDate(row[dateCol]) : null,
        amount: parseAmount(row[amountCol]),
        description: descCol ? String(row[descCol] ?? '').trim() : '',
        invoice_number: nature === 'invoice' ? String(row[invoiceNumCol] ?? '').trim() : undefined,
        tax_id: nature === 'invoice' ? String(row[taxIdCol] ?? '').trim() : undefined,
        tz: nature === 'salary' ? String(row[tzCol] ?? '').trim() : undefined,
        salary_month: nature === 'salary' ? parseMonth(row[salaryMonthCol]) : undefined,
        raw: row,
      }));

      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId, kind, source: 'file', strategy, category, mapping_id: selectedMappingId || undefined, mapping_label: mappingLabel || undefined, source_file: fileName, rows }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה בטעינה');

      const imported = data.summary.filter((s: { status: string }) => s.status === 'imported').length;
      const skipped = data.summary.filter((s: { status: string }) => s.status === 'skipped').length;
      const replaced = data.summary.filter((s: { status: string }) => s.status === 'replaced').length;
      const invalid = data.summary.filter((s: { status: string }) => s.status === 'invalid').length;
      const sum = Number(data.loadedTotal ?? 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      setSuccess(`סה"כ נטען ${sum} ₪. שורות: ${imported} שורות חדשות, ${replaced} הוחלפו, ${skipped} דולגו (כבר נטענו)${data.removed ? `, ${data.removed} שורות ישנות הוסרו` : ''}`);
      if (invalid) {
        const reasons = [...new Set(data.summary.filter((s: { error?: string }) => s.error).map((s: { error: string }) => s.error))];
        setError(`${invalid} שורות לא נטענו: ${reasons.join('; ')}. שורות סיכום בתחתית הקובץ אמורות להופיע כאן.`);
      }
      setParsedRows([]);
      setHeaders([]);
      setFileName('');
      setSheets([]);
      loadEntries();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setUploading(false);
    }
  }

  async function handleManualAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!manualAmount) return;
    if (!category.trim()) { setError('יש לבחור קטגוריה (שכר, רכש, חוגים...)'); return; }
    if (manualNature === 'salary' && (!manualTz || !manualSalaryMonth)) {
      setError('יש להזין ת.ז וחודש שכר'); return;
    }
    if (manualNature === 'invoice' && (!manualInvoiceNum || !manualTaxId)) {
      setError('יש להזין מספר חשבונית וח.פ/ת.ז'); return;
    }
    if (manualNature === 'other' && !manualDesc.trim()) {
      setError('יש להזין פרוט'); return;
    }
    setError('');
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: projectId,
          kind,
          source: 'manual',
          category,
          rows: [{
            nature: manualNature,
            date: manualNature !== 'salary' ? (manualDate || null) : null,
            amount: parseAmount(manualAmount),
            description: manualDesc.trim(),
            invoice_number: manualNature === 'invoice' ? manualInvoiceNum : undefined,
            tax_id: manualNature === 'invoice' ? manualTaxId : undefined,
            tz: manualNature === 'salary' ? manualTz : undefined,
            salary_month: manualNature === 'salary' ? manualSalaryMonth : undefined,
            raw: {},
          }],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה בשמירה');
      const result = data.summary[0] as { status: string; error?: string };
      if (result.status === 'invalid') throw new Error(result.error ?? 'שורה לא תקינה');
      if (result.status === 'skipped') throw new Error('השורה כבר קיימת ולא נוספה שוב');
      setManualDate(''); setManualAmount(''); setManualDesc(''); setManualInvoiceNum(''); setManualTaxId(''); setManualTz(''); setManualSalaryMonth(''); setManualOpen(false);
      loadEntries();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    }
  }

  async function handleDeleteEntry(id: string) {
    if (!confirm('למחוק שורה זו?')) return;
    try {
      const res = await fetch(`/api/expenses?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה במחיקה');
      loadEntries();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    }
  }

  const total = entries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#1f2328]">{label}</h3>
        <span className="text-sm font-mono text-[#1f2328]">
          סה&quot;כ: {total.toLocaleString('he-IL', { minimumFractionDigits: 2 })} ₪
        </span>
      </div>

      {error && <div className="mb-3 p-2 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-xs text-[#cf222e]">{error}</div>}
      {success && <div className="mb-3 p-2 bg-[#f0fff4] border border-[#96d6a0] rounded-lg text-xs text-[#1a7f37]">{success}</div>}

      {canEdit && !locked && (
        <div className="mb-4 space-y-3 border border-[#d1d9e0] rounded-lg p-3 bg-[#f6f8fa]">
          <div>
            <label className="block text-xs text-[#636c76] mb-1">מהות הקובץ</label>
            <div className="flex gap-2">
              {(Object.keys(NATURE_LABELS) as ExpenseNature[]).map((n) => (
                <button
                  key={n}
                  onClick={() => { setNature(n); setSelectedMappingId(''); }}
                  className={`px-3 py-1 text-xs rounded-lg border ${nature === n ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white text-[#636c76] border-[#d1d9e0]'}`}
                >
                  {NATURE_LABELS[n]}
                </button>
              ))}
              <label className="flex items-center gap-1 text-xs text-[#636c76] mr-auto">
                קטגוריה *:
                <input placeholder="בחר או הקלד" list={`cat-${kind}`} value={category} onChange={(e) => setCategory(e.target.value)} className="w-32 border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white" />
                <datalist id={`cat-${kind}`}>{CATEGORIES[kind].map((c) => <option key={c} value={c} />)}</datalist>
              </label>
            </div>
            <p className="text-xs text-[#9a6700] mt-1">
              {NATURE_HINTS[nature]}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label className="px-3 py-1.5 bg-white border border-[#d1d9e0] text-[#1f2328] text-xs font-medium rounded-lg cursor-pointer hover:bg-[#f0f3f6]">
              📄 בחר קובץ Excel/CSV
              <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
            </label>
            <button onClick={() => setPasteOpen((v) => !v)} className="px-3 py-1.5 bg-white border border-[#d1d9e0] text-[#1f2328] text-xs font-medium rounded-lg hover:bg-[#f0f3f6]">
              📋 הדבק מגיליון
            </button>
            {sheets.length > 1 && (
              <select onChange={(e) => showTable(sheets[Number(e.target.value)].table)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white" aria-label="לשונית בקובץ">
                {sheets.map((t, i) => <option key={t.name} value={i}>{t.name} ({t.table.rows.length})</option>)}
              </select>
            )}
            {fileName && <span className="text-xs text-[#636c76]">{fileName} ({parsedRows.length} שורות)</span>}
            <button onClick={() => setManualOpen((v) => !v)} className="text-xs text-[#0969da] hover:underline mr-auto">
              + הזנה ידנית (שורה בודדת)
            </button>
          </div>

          {pasteOpen && (
            <div className="space-y-2 pt-2 border-t border-[#d1d9e0]">
              <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={5} placeholder="העתק מהגיליון את הטבלה כולל שורת הכותרת, והדבק כאן" className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs font-mono" />
              <button onClick={handlePaste} className="px-3 py-1.5 bg-[#0969da] text-white text-xs font-medium rounded-lg hover:bg-[#0860ca]">קרא את הטבלה</button>
            </div>
          )}

          {manualOpen && (
            <form onSubmit={handleManualAdd} className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#d1d9e0]">
              <div className="col-span-2 sm:col-span-4 flex gap-2">
                {(Object.keys(NATURE_LABELS) as ExpenseNature[]).map((n) => (
                  <button key={n} type="button" onClick={() => setManualNature(n)} className={`px-3 py-1 text-xs rounded-lg border ${manualNature === n ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white text-[#636c76] border-[#d1d9e0]'}`}>{NATURE_LABELS[n]}</button>
                ))}
              </div>
              {manualNature === 'invoice' ? (
                <>
                  <input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="תאריך" />
                  <input required value={manualInvoiceNum} onChange={(e) => setManualInvoiceNum(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="מספר חשבונית *" />
                  <input required value={manualTaxId} onChange={(e) => setManualTaxId(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="ח.פ *" />
                </>
              ) : manualNature === 'other' ? (
                <input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" aria-label="תאריך" />
              ) : (
                <>
                  <input required value={manualTz} onChange={(e) => setManualTz(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="ת.ז *" />
                  <input required value={manualSalaryMonth} onChange={(e) => setManualSalaryMonth(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="חודש שכר * (למשל 2026-03)" />
                </>
              )}
              <input required inputMode="decimal" value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="סכום *" />
              <input value={manualDesc} onChange={(e) => setManualDesc(e.target.value)} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" placeholder="פרוט" />
              <button type="submit" className="col-span-2 sm:col-span-4 px-3 py-1.5 bg-[#1f883d] text-white text-xs font-medium rounded-lg hover:bg-[#1a7f37]">הוסף שורה</button>
            </form>
          )}

          {headers.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#d1d9e0]">
              {mappings.filter((m) => m.nature === nature).length > 0 && (
                <div>
                  <label className="block text-xs text-[#636c76] mb-1">תבנית מיפוי שמורה</label>
                  <select
                    value={selectedMappingId}
                    onChange={(e) => {
                      const m = mappings.find((x) => x._id === e.target.value);
                      if (m) applyMapping(m);
                      else setSelectedMappingId('');
                    }}
                    className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white"
                  >
                    <option value="">— בחר תבנית (או הגדר חדש למטה) —</option>
                    {mappings.filter((m) => m.nature === nature).map((m) => <option key={m._id} value={m._id}>{m.label}</option>)}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-xs text-[#636c76] mb-1">עמודת סכום *</label>
                  <select value={amountCol} onChange={(e) => setAmountCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                    <option value="">— בחר —</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#636c76] mb-1">עמודת פרוט</label>
                  <select value={descCol} onChange={(e) => setDescCol(e.target.value === NONE ? '' : e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                    <option value={NONE}>— ללא —</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
                {nature === 'invoice' ? (
                  <>
                    <div>
                      <label className="block text-xs text-[#636c76] mb-1">עמודת תאריך *</label>
                      <select value={dateCol} onChange={(e) => setDateCol(e.target.value === NONE ? '' : e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                        <option value="">— בחר —</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#636c76] mb-1">עמודת מספר חשבונית/הזמנה *</label>
                      <select value={invoiceNumCol} onChange={(e) => setInvoiceNumCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                        <option value="">— בחר —</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#636c76] mb-1">עמודת מספר ספק/ח.פ *</label>
                      <select value={taxIdCol} onChange={(e) => setTaxIdCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                        <option value="">— בחר —</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                  </>
                ) : nature === 'other' ? (
                  <div>
                    <label className="block text-xs text-[#636c76] mb-1">עמודת תאריך</label>
                    <select value={dateCol} onChange={(e) => setDateCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                      <option value="">— ללא —</option>
                      {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs text-[#636c76] mb-1">עמודת ת.ז *</label>
                      <select value={tzCol} onChange={(e) => setTzCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                        <option value="">— בחר —</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#636c76] mb-1">עמודת חודש שכר *</label>
                      <select value={salaryMonthCol} onChange={(e) => setSalaryMonthCol(e.target.value)} className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                        <option value="">— בחר —</option>
                        {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="flex items-center gap-1 text-xs text-[#636c76]">
                  <input type="checkbox" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} />
                  שמור כתבנית לשימוש חוזר:
                </label>
                {saveTemplate && (
                  <input value={mappingLabel} onChange={(e) => setMappingLabel(e.target.value)} placeholder="שם התבנית" className="border border-[#d1d9e0] rounded px-2 py-1 text-xs" />
                )}
                <div className="flex items-center gap-2 mr-auto">
                  <label className="text-xs text-[#636c76]">מה שכבר נטען:</label>
                  <select value={strategy} onChange={(e) => setStrategy(e.target.value as 'skip' | 'replace' | 'replace_all')} className="border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white">
                    <option value="skip">דלג על מה שכבר נטען</option>
                    <option value="replace">החלף מסמכים קיימים</option>
                    <option value="replace_all">החלף את כל הקטגוריה</option>
                  </select>
                </div>
                <button onClick={handleUpload} disabled={uploading} className="px-4 py-1.5 bg-[#1f883d] text-white text-xs font-medium rounded-lg hover:bg-[#1a7f37] disabled:opacity-60">
                  {uploading ? 'מעלה...' : `טען ${parsedRows.length} שורות`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {locked && <p className="text-xs text-[#9a6700] mb-3">הפרויקט נעול — לא ניתן לטעון נתונים חדשים.</p>}

      <div className="border border-[#d1d9e0] rounded-lg overflow-hidden max-h-64 overflow-y-auto">
        {loading ? (
          <div className="p-4 text-center text-xs text-[#636c76]">טוען...</div>
        ) : entries.length === 0 ? (
          <div className="p-4 text-center text-xs text-[#636c76]">אין רשומות עדיין</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[#f6f8fa]">
              <tr className="border-b border-[#d1d9e0]">
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">קטגוריה</th>
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">תאריך / חודש</th>
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">סכום</th>
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">פרוט</th>
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">מזהה</th>
                <th className="px-3 py-2 text-right font-medium text-[#636c76]">מקור</th>
                {canEdit && !locked && <th className="px-3 py-2"></th>}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e._id} className="border-b border-[#f0f3f6] hover:bg-[#f6f8fa]">
                  <td className="px-3 py-1.5 text-[#636c76]">{e.source === 'legacy_opening' ? 'יתרת פתיחה' : (e.category || (e.nature === 'other' ? 'כללי' : e.nature === 'salary' ? 'שכר' : 'חשבונית'))}</td>
                  <td className="px-3 py-1.5 text-[#636c76]">{e.nature === 'salary' ? e.salary_month : (e.date ? new Date(e.date).toLocaleDateString('he-IL') : '')}</td>
                  <td className="px-3 py-1.5 font-mono text-[#1f2328]">{Number(e.amount).toLocaleString('he-IL')}</td>
                  <td className="px-3 py-1.5 text-[#1f2328]">{e.description}</td>
                  <td className="px-3 py-1.5 text-[#636c76]">{e.source === 'legacy_opening' || e.nature === 'other' ? '—' : e.nature === 'salary' ? `ת.ז ${e.tz}` : `חשבונית ${e.invoice_number} · ח.פ ${e.tax_id}`}</td>
                  <td className="px-3 py-1.5 text-[#636c76]">{e.source === 'manual' ? 'ידני' : e.source === 'legacy_opening' ? 'גיליון ההתחשבנות' : e.source_file ?? 'קובץ'}</td>
                  {canEdit && !locked && (
                    <td className="px-3 py-1.5">
                      <button onClick={() => handleDeleteEntry(e._id)} className="text-[#cf222e] hover:underline">מחק</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
