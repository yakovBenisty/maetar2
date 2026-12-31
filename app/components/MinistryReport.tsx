'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { readWorkbook } from '@/lib/read-workbook';
import { REPORT_FIELDS, REPORT_FIELD_NAMES, parseMinistryReport, type ReportRow } from '@/lib/ministry-report';

interface ReportFile { _id: string; file_name: string; rows: ReportRow[]; uploaded_by: string; uploaded_at: string }

/** קובצי הדיווח הכספי למשרד החינוך, לצפייה בלבד. */
export default function MinistryReport({ projectId, locked }: { projectId: string; locked: boolean }) {
  const url = `/api/projects/${projectId}/ministry-report`;
  const [files, setFiles] = useState<ReportFile[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch(url);
    const data = await res.json();
    if (res.ok) setFiles(data.files); else setError(data.error ?? 'שגיאה בטעינה');
  }, [url]);
  useEffect(() => { load(); }, [load]);

  async function send(path: string, init: RequestInit) {
    const res = await fetch(path, init);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה');
    await load();
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>, replaceId?: string) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const rows = (await readWorkbook(file)).map((t) => parseMinistryReport(t.table)).find((r) => r && r.length > 0);
      if (!rows) throw new Error('זה לא קובץ דיווח למשרד: לא נמצאו העמודות "תיאור סעיף" ו"ערך לדוח הכספי"');
      await send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_name: file.name, rows, replace_id: replaceId }) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה');
    }
  }

  async function handleDelete(f: ReportFile) {
    if (!confirm(`למחוק את "${f.file_name}"?`)) return;
    setError('');
    await send(`${url}?file=${f._id}`, { method: 'DELETE' }).catch((err) => setError(err.message));
  }

  const picker = (text: string, className: string, replaceId?: string) => (
    <label className={`${className} cursor-pointer`}>
      {text}
      <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => handleFile(e, replaceId)} />
    </label>
  );

  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[#0550ae]">קובצי הדיווח הכספי למשרד החינוך. <b>למידע בלבד: הסכומים אינם נכנסים לחישוב ההתחשבנות.</b></p>
        {!locked && picker('+ העלה קובץ דיווח', 'px-3 py-1.5 bg-[#0969da] text-white text-xs font-medium rounded-lg hover:bg-[#0860ca] whitespace-nowrap')}
      </div>
      {error && <div role="alert" className="p-2 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-xs text-[#cf222e]">{error}</div>}
      {files.length === 0 ? <p className="text-xs text-[#636c76]">לא הועלו קבצים. העלאה אינה חובה.</p> : (
        <table className="w-full text-xs">
          <tbody>
            {files.map((f) => (
              <Fragment key={f._id}>
                <tr className="border-t border-[#d1d9e0]">
                  <td className="py-2 font-medium">{f.file_name}</td>
                  <td className="py-2 text-[#636c76]">{f.rows.length} שורות</td>
                  <td className="py-2 text-[#636c76]">{new Date(f.uploaded_at).toLocaleDateString('he-IL')} · {f.uploaded_by}</td>
                  <td className="py-2 whitespace-nowrap space-x-2 space-x-reverse">
                    <button aria-expanded={open === f._id} onClick={() => setOpen(open === f._id ? null : f._id)} className="text-[#0969da] hover:underline">{open === f._id ? 'סגור' : 'הצג'}</button>
                    {!locked && picker('החלף', 'text-[#0969da] hover:underline', f._id)}
                    {!locked && <button onClick={() => handleDelete(f)} className="text-[#cf222e] hover:underline">מחק</button>}
                  </td>
                </tr>
                {open === f._id && (
                  <tr>
                    <td colSpan={4} className="pb-3">
                      <div className="border border-[#d1d9e0] rounded-lg overflow-auto max-h-[32rem]">
                        <table className="w-full">
                          <thead className="sticky top-0 bg-[#f6f8fa]"><tr>{REPORT_FIELD_NAMES.map((n) => <th key={n} className="px-3 py-2 text-right font-medium text-[#636c76]">{REPORT_FIELDS[n].label}</th>)}</tr></thead>
                          <tbody>
                            {f.rows.map((r, i) => (
                              <tr key={i} className="border-t border-[#f0f3f6]">{REPORT_FIELD_NAMES.map((n) => <td key={n} className="px-3 py-1.5">{r[n]}</td>)}</tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
