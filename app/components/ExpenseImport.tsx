'use client';

import { useState } from 'react';
import { parseAmount, parseDate, parseMonth, parsePasted, toTable, type ExpenseNature, type ParsedTable, type RowPlan } from '@/lib/expense-parse';
import { FIELDS, detectColumns, detectNature, headerSignature, type ColumnMap, type FieldName } from '@/lib/expense-columns';
import type { ExpenseKind } from '@/app/api/expenses/mappings/route';

export const NATURE_LABELS: Record<ExpenseNature, string> = { salary: 'תלושי שכר', invoice: 'חשבוניות', other: 'כללי (סכום ופרוט)' };

export interface UploadedFile { batchId: string; name: string; category: string }

interface Props {
  projectId: string;
  kind: ExpenseKind;
  category: string;
  onCategory: (c: string) => void;
  /** קובץ קיים שהטעינה הזו מחליפה */
  replacing: UploadedFile | null;
  onDone: (message: string) => void;
  onCancel: () => void;
}

interface Check { summary: RowPlan[]; loadedTotal: number; removed: number; removedTotal: number }

const money = (n: number) => n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const input = 'border border-[#d1d9e0] rounded px-2 py-1 text-xs bg-white';
const secondary = 'px-3 py-1.5 bg-white border border-[#d1d9e0] text-[#1f2328] text-xs font-medium rounded-lg hover:bg-[#f0f3f6]';
const primary = 'px-4 py-1.5 bg-[#1f883d] text-white text-xs font-medium rounded-lg hover:bg-[#1a7f37] disabled:opacity-60';

const STATUS: Record<RowPlan['status'], { label: string; color: string }> = {
  imported: { label: 'תקינה', color: 'text-[#1a7f37]' },
  replaced: { label: 'מחליפה קיימת', color: 'text-[#0969da]' },
  skipped: { label: 'כבר קיימת, לא תיטען', color: 'text-[#9a6700]' },
  invalid: { label: 'חסר נתון, לא תיטען', color: 'text-[#cf222e]' },
};

export default function ExpenseImport({ projectId, kind, category, onCategory, replacing, onDone, onCancel }: Props) {
  const isReservation = kind === 'reservation';
  const [nature, setNature] = useState<ExpenseNature>('invoice');
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<{ name: string; table: ParsedTable }[]>([]);
  const [table, setTable] = useState<ParsedTable | null>(null);
  const [columns, setColumns] = useState<ColumnMap>({});
  const [uncertain, setUncertain] = useState<FieldName[]>([]);
  const [remembered, setRemembered] = useState(false);
  const [fixedMonth, setFixedMonth] = useState('');
  const [duplicates, setDuplicates] = useState<'skip' | 'replace'>('skip');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /** התאמה שאושרה בעבר לאותן כותרות גוברת על הזיהוי האוטומטי. */
  async function identify(next: ParsedTable, forced?: ExpenseNature) {
    setTable(next);
    setCheck(null);
    setError('');
    const signature = headerSignature(next.headers);
    const res = await fetch(`/api/expenses/mappings?project_id=${projectId}&kind=${kind}`).catch(() => null);
    const saved = ((res?.ok ? (await res.json()).mappings : []) as { nature: ExpenseNature; signature: string; columns: ColumnMap; category: string }[])
      .find((m) => m.signature === signature && (!forced || m.nature === forced));
    setRemembered(!!saved);
    if (saved) {
      setNature(saved.nature);
      setColumns(saved.columns);
      setUncertain([]);
      if (!category && saved.category) onCategory(saved.category);
      return;
    }
    const kindOfFile = forced ?? detectNature(next) ?? 'other';
    const found = detectColumns(next, kindOfFile, isReservation);
    setNature(kindOfFile);
    setColumns(found.columns);
    setUncertain(found.uncertain);
    if (!category && kindOfFile === 'salary') onCategory('שכר');
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // מאפשר לבחור שוב את אותו קובץ
    if (!file) return;
    setError('');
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
      setFileName(file.name);
      await identify(tables[0].table);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בקריאת הקובץ');
    }
  }

  async function handlePaste() {
    const pasted = parsePasted(pasteText);
    if (pasted.rows.length === 0) { setError('לא נמצאו שורות. יש להעתיק מהגיליון כולל שורת הכותרת.'); return; }
    setSheets([]);
    setFileName('הדבקה מגיליון');
    setPasteOpen(false);
    setPasteText('');
    await identify(pasted);
  }

  const read = (row: Record<string, unknown>, field: FieldName) => (columns[field] ? row[columns[field]!] : '');
  const convert = (row: Record<string, unknown>) => ({
    nature,
    amount: parseAmount(read(row, 'amount')),
    date: parseDate(read(row, 'date')),
    description: String(read(row, 'description') ?? ''),
    invoice_number: String(read(row, 'invoice_number') ?? ''),
    tax_id: String(read(row, 'tax_id') ?? ''),
    tz: String(read(row, 'tz') ?? ''),
    salary_month: columns.salary_month ? parseMonth(read(row, 'salary_month')) : fixedMonth,
    raw: row,
  });

  const missing = FIELDS[nature].filter((f) => f.required && !columns[f.name] && !(f.name === 'salary_month' && fixedMonth));

  async function send(dryRun: boolean) {
    if (!table) return;
    if (missing.length > 0) { setError(`יש לבחור עמודה עבור: ${missing.map((f) => f.label).join(', ')}`); return; }
    if (!category.trim()) { setError('יש לבחור קטגוריה (שכר, רכש, חוגים...)'); return; }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: projectId, kind, source: 'file', category, source_file: fileName, dry_run: dryRun,
          strategy: replacing ? 'replace_file' : duplicates,
          replace_batch_id: replacing?.batchId,
          rows: table.rows.map(convert),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה בטעינה');
      if (dryRun) { setCheck(data); return; }
      // זיכרון העמודות הוא נוחות בלבד: כישלון שלו לא מבטל טעינה שהצליחה
      await fetch('/api/expenses/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId, kind, nature, headers: table.headers, columns, category }),
      }).catch(() => null);
      const loaded = data.summary.filter((s: RowPlan) => s.status === 'imported' || s.status === 'replaced').length;
      onDone(`נטענו ${loaded} שורות בסך ${money(data.loadedTotal)} ₪${data.removed ? `, והוסרו ${data.removed} שורות קודמות` : ''}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setBusy(false);
    }
  }

  const change = (update: () => void) => { update(); setCheck(null); };
  const fileTotal = table && columns.amount ? table.rows.reduce((s, r) => s + (parseAmount(r[columns.amount!]) ?? 0), 0) : 0;
  const loadable = check?.summary.filter((s) => s.status === 'imported' || s.status === 'replaced').length ?? 0;
  const flagged = check?.summary.map((s, i) => ({ ...s, i })).filter((s) => s.status !== 'imported' || s.warning) ?? [];
  const otherNature = table ? detectNature(table) : null;

  return (
    <div className="mb-4 space-y-3 border border-[#d1d9e0] rounded-lg p-3 bg-[#f6f8fa]">
      {replacing && (
        <p className="text-xs text-[#9a6700]">הקובץ שייטען יחליף את &quot;{replacing.name}&quot;. הקובץ הקודם יוסר רק אחרי טעינה מוצלחת.</p>
      )}
      {error && <div role="alert" className="p-2 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-xs text-[#cf222e]">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <label className={`${secondary} cursor-pointer`}>
          📄 בחר קובץ Excel/CSV
          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
        </label>
        <button onClick={() => setPasteOpen((v) => !v)} className={secondary}>📋 הדבק מגיליון</button>
        {sheets.length > 1 && (
          <select aria-label="לשונית בקובץ" className={input} onChange={(e) => identify(sheets[Number(e.target.value)].table)}>
            {sheets.map((t, i) => <option key={t.name} value={i}>{t.name} ({t.table.rows.length})</option>)}
          </select>
        )}
        {table && <span className="text-xs text-[#636c76]">{fileName} · {table.rows.length} שורות</span>}
        <button onClick={onCancel} className="text-xs text-[#636c76] hover:underline mr-auto">סגור</button>
      </div>

      {pasteOpen && (
        <div className="space-y-2">
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={5} placeholder="העתק מהגיליון את הטבלה כולל שורת הכותרת, והדבק כאן" className="w-full border border-[#d1d9e0] rounded px-2 py-1 text-xs font-mono" />
          <button onClick={handlePaste} className={secondary}>קרא את הטבלה</button>
        </div>
      )}

      {table && (
        <div className="space-y-3 pt-2 border-t border-[#d1d9e0]">
          <div className="flex items-center gap-2 flex-wrap text-xs text-[#636c76]">
            <span>אזור דיווח:</span>
            {(Object.keys(NATURE_LABELS) as ExpenseNature[]).map((n) => (
              <button key={n} aria-pressed={nature === n} onClick={() => identify(table, n)} className={`px-3 py-1 rounded-lg border ${nature === n ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white border-[#d1d9e0]'}`}>
                {isReservation && n === 'invoice' ? 'הזמנות' : NATURE_LABELS[n]}
              </button>
            ))}
            {remembered ? <span className="text-[#1a7f37]">✓ לפי ההתאמה שאושרה בפעם הקודמת</span>
              : otherNature && otherNature !== nature ? <span className="text-[#9a6700]">⚠️ הקובץ נראה כמו {NATURE_LABELS[otherNature]}</span> : null}
          </div>

          <table className="w-full text-xs">
            <thead>
              <tr className="text-right text-[#636c76]">
                <th className="py-1 font-medium">שדה במערכת</th><th className="py-1 font-medium">עמודה בקובץ</th><th className="py-1 font-medium">דוגמה</th><th className="py-1 font-medium">זיהוי</th>
              </tr>
            </thead>
            <tbody>
              {FIELDS[nature].map((f) => {
                const column = columns[f.name];
                const sample = column ? table.rows.map((r) => String(r[column] ?? '').trim()).find(Boolean) : '';
                return (
                  <tr key={f.name} className="border-t border-[#d1d9e0]">
                    <td className="py-1.5">{f.label}{f.required ? ' *' : ''}</td>
                    <td className="py-1.5">
                      <select
                        aria-label={f.label}
                        value={column ?? ''}
                        onChange={(e) => change(() => {
                          setColumns((prev) => ({ ...prev, [f.name]: e.target.value || undefined }));
                          setUncertain((prev) => prev.filter((x) => x !== f.name));
                        })}
                        className={`${input} w-52`}
                      >
                        <option value="">— ללא —</option>
                        {table.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                      {f.name === 'salary_month' && !column && (
                        <input aria-label="חודש לכל הקובץ" type="month" value={fixedMonth} onChange={(e) => change(() => setFixedMonth(e.target.value))} className={`${input} mr-2`} />
                      )}
                    </td>
                    <td className="py-1.5 text-[#636c76] max-w-48 truncate">{f.name === 'date' && sample ? parseDate(sample) ?? sample : sample}</td>
                    <td className="py-1.5">
                      {column ? (uncertain.includes(f.name) ? <span className="text-[#9a6700]">לבדיקה</span> : <span className="text-[#1a7f37]">✓</span>)
                        : missing.some((m) => m.name === f.name) ? <span className="text-[#cf222e]">לא זוהה, יש לבחור</span> : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="flex items-center gap-3 flex-wrap">
            {!replacing && (
              <label className="text-xs text-[#636c76]">
                מסמכים שכבר נטענו:{' '}
                <select value={duplicates} onChange={(e) => change(() => setDuplicates(e.target.value as 'skip' | 'replace'))} className={input}>
                  <option value="skip">דלג עליהם</option>
                  <option value="replace">החלף אותם</option>
                </select>
              </label>
            )}
            <button onClick={() => send(true)} disabled={busy} className={`${secondary} mr-auto`}>{busy ? 'רגע...' : 'בדוק לפני טעינה'}</button>
          </div>
        </div>
      )}

      {check && table && (
        <div className="space-y-2 pt-2 border-t border-[#d1d9e0] text-xs">
          <div className="flex gap-4 flex-wrap">
            {(Object.keys(STATUS) as RowPlan['status'][]).map((s) => {
              const count = check.summary.filter((r) => r.status === s).length;
              return count > 0 && <span key={s} className={STATUS[s].color}>{STATUS[s].label}: <b>{count}</b></span>;
            })}
          </div>
          <div>
            סה&quot;כ בעמודת הסכום בקובץ: <b className="font-mono">{money(fileTotal)}</b> ₪ · ייטען: <b className="font-mono">{money(check.loadedTotal)}</b> ₪
            {check.removed > 0 && <> · יוסרו {check.removed} שורות קודמות בסך <b className="font-mono">{money(check.removedTotal)}</b> ₪</>}
          </div>
          {Math.abs(fileTotal - check.loadedTotal) >= 0.01 && (
            <p className="text-[#9a6700]">הסכומים שונים בגלל השורות המסומנות למטה. שורת סיכום בתחתית הקובץ אמורה להופיע כ&quot;חסר נתון&quot;.</p>
          )}
          {flagged.length > 0 && (
            <div className="max-h-48 overflow-y-auto border border-[#d1d9e0] rounded-lg bg-white">
              <table className="w-full">
                <tbody>
                  {flagged.slice(0, 200).map((r) => (
                    <tr key={r.i} className="border-b border-[#f0f3f6]">
                      <td className="px-2 py-1 text-[#636c76]">שורה {r.i + 1}</td>
                      <td className={`px-2 py-1 ${STATUS[r.status].color}`}>{STATUS[r.status].label}</td>
                      <td className="px-2 py-1 font-mono">{String(read(table.rows[r.i], 'amount') ?? '')}</td>
                      <td className="px-2 py-1 text-[#636c76]">{r.error ?? r.warning ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {flagged.length > 200 && <p className="px-2 py-1 text-[#636c76]">ועוד {flagged.length - 200} שורות</p>}
            </div>
          )}
          <button onClick={() => send(false)} disabled={busy || loadable === 0} className={primary}>
            {loadable === 0 ? 'אין שורות לטעינה' : `${replacing ? 'החלף את הקובץ' : 'טען'} · ${loadable} שורות`}
          </button>
        </div>
      )}
    </div>
  );
}
