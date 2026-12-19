'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { WorkBook } from 'xlsx'
import {
  FILE_TYPES, FILE_TYPE_ORDER, cellText, detectHeaderRow, suggestMapping, detectDateOrder, parseDate,
  isTextFile, decodeText, ENCODING_LABELS, matchesAuthority, normCode, type Authority,
  type AuthFileType, type RowFilter, type SavedMapping, type EncodingChoice, type TextEncoding,
} from '@/lib/authority-files'

// ─── Types ────────────────────────────────────────────────────────────────────

interface FileMeta {
  type: AuthFileType; period: string; filename: string; rows: number
  skipped: number; duplicates: number; uploaded_by: string; uploaded_at: string
}

interface ParsedFile {
  filename: string
  sheetNames: string[]
  sheet: string
  grid: unknown[][]        // כל שורות הגיליון
  headerRow: number
  /** בקובץ טקסט (CSV): הקידוד שבו פוענח */
  encoding: TextEncoding | null
}

const NONE = ''
const MAX_FILTER_VALUES = 400

function currentPeriod(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function fmtPeriod(p: string): string {
  const [y, m] = p.split('-')
  return `${m}/${y}`
}

/** כותרות ייחודיות: עמודה בלי כותרת או כותרת כפולה מקבלות שם מובחן. */
function uniqueHeaders(row: unknown[], width: number): string[] {
  const seen = new Map<string, number>()
  return Array.from({ length: width }, (_, i) => {
    let h = cellText(row[i]) || `עמודה ${i + 1}`
    const n = (seen.get(h) ?? 0) + 1
    seen.set(h, n)
    if (n > 1) h = `${h} (${n})`
    return h
  })
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AuthorityFilesPage() {
  const [period, setPeriod] = useState(currentPeriod())
  const [metas, setMetas] = useState<FileMeta[]>([])
  const [saved, setSaved] = useState<SavedMapping[]>([])
  const [authority, setAuthority] = useState<Authority | null>(null)
  const [authKgs, setAuthKgs] = useState<Set<string> | null>(null)
  const [amhiCodes, setAmhiCodes] = useState<Set<string>>(new Set())
  const [type, setType] = useState<AuthFileType>('itur')
  const [parsed, setParsed] = useState<ParsedFile | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [filters, setFilters] = useState<RowFilter[]>([])
  const [mappingSource, setMappingSource] = useState<'saved' | 'suggested' | ''>('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const wbRef = useRef<WorkBook | null>(null)
  const bytesRef = useRef<Uint8Array | null>(null)

  const loadStatus = useCallback(async () => {
    const d = await fetch(`/api/authority-files?period=${period}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null)
    if (d?.ok) {
      setMetas(d.files ?? []); setSaved(d.mappings ?? [])
      setAuthority(d.authority ?? null)
      setAuthKgs(Array.isArray(d.authorityKindergartens) ? new Set<string>(d.authorityKindergartens) : null)
      setAmhiCodes(new Set<string>(d.amhiCodes ?? []))
    }
  }, [period])

  useEffect(() => { loadStatus() }, [loadStatus])

  // ── עמודות ונתונים מהגיליון ───────────────────────────────────────────────

  const table = useMemo(() => {
    if (!parsed) return null
    const width = Math.max(0, ...parsed.grid.slice(0, parsed.headerRow + 50).map(r => r?.length ?? 0))
    const headerCells = parsed.grid[parsed.headerRow] ?? []
    const headers = uniqueHeaders(headerCells, width)
    const headerKey = headerCells.map(cellText).join('|')
    const rows = parsed.grid
      .slice(parsed.headerRow + 1)
      .filter(r => r && r.some(c => cellText(c) !== ''))
      .filter(r => r.map(cellText).join('|') !== headerKey)   // שורת כותרות שחוזרת בתוך הקובץ
    const columns = headers.map((_, i) => rows.map(r => r[i]))
    return { headers, rows, columns }
  }, [parsed])

  const colIndex = useCallback((h: string) => table?.headers.indexOf(h) ?? -1, [table])

  // מיפוי התחלתי: המיפוי השמור לסוג הקובץ אם כל העמודות שלו קיימות בקובץ, אחרת הצעה אוטומטית.
  const initMapping = useCallback((t: AuthFileType, headers: string[], columns: unknown[][]) => {
    const s = saved.find(x => x.type === t)
    const savedOk = s && Object.values(s.mapping).length > 0 && Object.values(s.mapping).every(h => headers.includes(h))
    if (savedOk) {
      setMapping({ ...s!.mapping })
      setFilters((s!.filters ?? []).filter(f => headers.includes(f.column)))
      setMappingSource('saved')
    } else {
      setMapping(suggestMapping(headers, columns, t))
      setFilters((s?.filters ?? []).filter(f => headers.includes(f.column)))
      setMappingSource('suggested')
    }
  }, [saved])

  useEffect(() => {
    if (table) initMapping(type, table.headers, table.columns)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, type])

  /** קריאת הקובץ: Excel כמו שהוא; CSV מפוענח קודם לעברית תקינה (UTF-8 / Windows-1255 / UTF-16). */
  const readWorkbook = async (filename: string, bytes: Uint8Array, choice: EncodingChoice) => {
    const XLSX = await import('xlsx')
    if (isTextFile(filename, bytes)) {
      const { text, encoding } = decodeText(bytes, choice)
      // raw: ערכים נשארים טקסט (ת"ז עם אפסים מובילים, תאריכים) — הנרמול נעשה בשדות עצמם
      return { wb: XLSX.read(text, { type: 'string', raw: true }), encoding }
    }
    return { wb: XLSX.read(bytes, { type: 'array', cellDates: true }), encoding: null }
  }

  const loadParsed = async (filename: string, bytes: Uint8Array, choice: EncodingChoice) => {
    const XLSX = await import('xlsx')
    const { wb, encoding } = await readWorkbook(filename, bytes, choice)
    const sheet = wb.SheetNames[0]
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, raw: true, defval: '' })
    wbRef.current = wb
    setParsed({ filename, sheetNames: wb.SheetNames, sheet, grid, headerRow: detectHeaderRow(grid, type), encoding })
  }

  const onFile = async (file: File) => {
    setMsg(null)
    setBusy(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      bytesRef.current = bytes
      await loadParsed(file.name, bytes, 'auto')
    } catch (e) {
      setMsg({ kind: 'err', text: `לא ניתן לקרוא את הקובץ: ${e instanceof Error ? e.message : 'שגיאה'}` })
    } finally {
      setBusy(false)
    }
  }

  const onEncoding = async (choice: EncodingChoice) => {
    if (!parsed || !bytesRef.current) return
    await loadParsed(parsed.filename, bytesRef.current, choice)
  }

  const onSheet = async (sheet: string) => {
    if (!parsed) return
    const XLSX = await import('xlsx')
    const wb = wbRef.current
    if (!wb) return
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, raw: true, defval: '' })
    setParsed({ ...parsed, sheet, grid, headerRow: detectHeaderRow(grid, type) })
  }

  // ── סינון שורות ───────────────────────────────────────────────────────────

  const filteredRows = useMemo(() => {
    if (!table) return []
    const active = filters.filter(f => f.values.length > 0 && colIndex(f.column) >= 0)
    if (active.length === 0) return table.rows
    return table.rows.filter(r => active.every(f => f.values.includes(cellText(r[colIndex(f.column)]))))
  }, [table, filters, colIndex])

  const def = FILE_TYPES[type]

  const dateOrders = useMemo(() => {
    const o: Record<string, 'dmy' | 'mdy'> = {}
    for (const f of def.fields) {
      if (f.kind !== 'date' || !mapping[f.key]) continue
      const i = colIndex(mapping[f.key])
      o[f.key] = detectDateOrder(filteredRows.slice(0, 2000).map(r => r[i]))
    }
    return o
  }, [def, mapping, filteredRows, colIndex])

  const fieldValue = useCallback((row: unknown[], key: string): string => {
    const h = mapping[key]
    if (!h) return ''
    const v = row[colIndex(h)]
    const f = def.fields.find(x => x.key === key)
    if (f?.kind === 'date') return parseDate(v, dateOrders[key] ?? 'dmy')
    return cellText(v)
  }, [mapping, colIndex, def, dateOrders])

  // שיוך למוטב הרשות (מידע בלבד — הסינון נעשה בחישוב, כדי שאפשר יהיה לדווח על סמלים חסרים)
  const authorityStats = useMemo(() => {
    if (!authority || !table) return null
    if (type === 'amhi') {
      if (!mapping.mutav_code && !mapping.mutav_name) return { kind: 'amhi-unmapped' as const }
      const mine = filteredRows.filter(r => matchesAuthority(
        mapping.mutav_code ? r[colIndex(mapping.mutav_code)] : '', mapping.mutav_name ? r[colIndex(mapping.mutav_name)] : '', authority) === true).length
      return { kind: 'amhi' as const, mine, total: filteredRows.length }
    }
    if (!mapping.mosad_code) return null
    if (!authKgs) return { kind: 'no-amhi' as const }
    const counts = new Map<string, { inAuth: boolean; inAmhi: boolean; n: number; name: string }>()
    const ci = colIndex(mapping.mosad_code), ni = mapping.mosad_name ? colIndex(mapping.mosad_name) : -1
    for (const r of filteredRows) {
      const code = normCode(r[ci])
      const c = counts.get(code) ?? { inAuth: authKgs.has(code), inAmhi: amhiCodes.has(code), n: 0, name: ni >= 0 ? cellText(r[ni]) : '' }
      c.n++
      counts.set(code, c)
    }
    const mine = [...counts.values()].filter(c => c.inAuth).reduce((t, c) => t + c.n, 0)
    const notInAmhi = [...counts.entries()].filter(([, c]) => !c.inAmhi).map(([code, c]) => ({ code, ...c }))
    return { kind: 'rows' as const, mine, total: filteredRows.length, notInAmhi }
  }, [authority, table, type, mapping, filteredRows, colIndex, authKgs, amhiCodes])

  const missingRequired = def.fields.filter(f => f.required && !mapping[f.key])
  const incompleteRows = useMemo(
    () => missingRequired.length ? 0 : filteredRows.filter(r => def.fields.some(f => f.required && !fieldValue(r, f.key))).length,
    [filteredRows, def, fieldValue, missingRequired.length],
  )

  const upload = async () => {
    if (!parsed || !table || missingRequired.length) return
    const existing = metas.find(m => m.type === type)
    if (existing && !confirm(`כבר נטען קובץ ${def.label} לחודש ${fmtPeriod(period)} (${existing.rows.toLocaleString()} שורות). להחליף אותו?`)) return
    setBusy(true); setMsg(null)
    try {
      const rows = filteredRows.map(r => {
        const o: Record<string, string> = {}
        for (const f of def.fields) if (mapping[f.key]) o[f.key] = fieldValue(r, f.key)
        return o
      })
      const res = await fetch('/api/authority-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, period, filename: parsed.filename, mapping, filters, rows, sourceRows: table.rows.length }),
      })
      const d = await res.json().catch(() => null)
      if (!res.ok || !d?.ok) throw new Error(d?.error ?? `שגיאת שרת (${res.status})`)
      const notes = [
        d.skipped ? `${d.skipped.toLocaleString()} שורות בלי ערך בשדה חובה דולגו` : '',
        d.duplicates ? `${d.duplicates.toLocaleString()} שורות כפולות הוסרו` : '',
      ].filter(Boolean).join(' · ')
      setMsg({ kind: 'ok', text: `נטענו ${d.rows.toLocaleString()} שורות של ${def.label} לחודש ${fmtPeriod(period)}${notes ? ` (${notes})` : ''}.` })
      setParsed(null)
      await loadStatus()
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'שגיאה בטעינה' })
    } finally {
      setBusy(false)
    }
  }

  const removeFile = async (t: AuthFileType) => {
    if (!confirm(`למחוק את קובץ ${FILE_TYPES[t].label} של ${fmtPeriod(period)}?`)) return
    await fetch(`/api/authority-files?type=${t}&period=${period}`, { method: 'DELETE' })
    await loadStatus()
  }

  const inputCls = 'bg-white border border-[#d1d9e0] text-[#1f2328] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#0969da]'

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[#1f2328] mb-1">קבצי רשות — גני ילדים</h1>
        <p className="text-[#636c76] text-sm">איתור תלמידים, מצבת, אמח&quot;י ושגויים לכל חודש. הקובץ נקרא בדפדפן ורק העמודות שממופות לשדות נשמרות.</p>
      </div>

      {/* חודש + מצב הקבצים */}
      <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-end gap-3 flex-wrap">
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">חודש</label>
            <input type="month" value={period} onChange={e => e.target.value && setPeriod(e.target.value)} className={inputCls} />
          </div>
          <a href={`/kindergarten-control?period=${period}`} className="px-4 py-2 text-sm bg-[#0969da] text-white rounded-lg hover:bg-[#0550ae]">
            לבקרת הגנים של {fmtPeriod(period)} ←
          </a>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FILE_TYPE_ORDER.map(t => {
            const m = metas.find(x => x.type === t)
            return (
              <div key={t} className={`rounded-lg border px-3 py-2.5 ${m ? 'border-[#1a7f37] bg-[#dafbe1]/40' : 'border-[#d1d9e0] bg-[#f6f8fa]'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-[#1f2328]">{m ? '✅' : '⬜'} {FILE_TYPES[t].label}</span>
                  {m && <button onClick={() => removeFile(t)} className="text-xs text-[#cf222e] hover:underline">מחק</button>}
                </div>
                <p className="text-xs text-[#636c76] mt-1">{FILE_TYPES[t].source}</p>
                {m ? (
                  <p className="text-xs text-[#1f2328] mt-1 truncate" title={m.filename}>
                    {m.rows.toLocaleString()} שורות · {m.filename}
                  </p>
                ) : <p className="text-xs text-[#9a6700] mt-1">לא נטען לחודש הזה</p>}
              </div>
            )
          })}
        </div>
      </div>

      {/* טעינת קובץ */}
      <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-4">
        <div className="flex items-end gap-3 flex-wrap">
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">סוג קובץ</label>
            <div className="flex gap-1 flex-wrap">
              {FILE_TYPE_ORDER.map(t => (
                <button key={t} onClick={() => { setType(t); setMsg(null); if (parsed) setParsed({ ...parsed, headerRow: detectHeaderRow(parsed.grid, t) }) }}
                  className={`px-3 py-2 text-sm rounded-lg border ${type === t ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white text-[#1f2328] border-[#d1d9e0] hover:bg-[#f0f3f6]'}`}>
                  {FILE_TYPES[t].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">קובץ (Excel או CSV)</label>
            <input type="file" accept=".xlsx,.xls,.csv,.txt,.tsv" disabled={busy}
              onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }}
              className="text-sm" />
          </div>
        </div>

        {msg && (
          <div className={`px-4 py-2.5 rounded-lg text-sm border ${msg.kind === 'ok' ? 'bg-[#dafbe1] border-[#1a7f37] text-[#116329]' : 'bg-[#ffebe9] border-[#cf222e] text-[#cf222e]'}`}>
            {msg.text}
          </div>
        )}

        {parsed && table && (
          <>
            <div className="flex items-end gap-3 flex-wrap text-sm">
              <span className="font-semibold text-[#1f2328]">{parsed.filename}</span>
              {parsed.encoding && (
                <label className="flex items-center gap-2 text-xs text-[#636c76]" title="אם העברית מופיעה משובשת בדוגמאות — בחר קידוד אחר">קידוד
                  <select value={parsed.encoding} onChange={e => onEncoding(e.target.value as EncodingChoice)} className={inputCls}>
                    {(Object.keys(ENCODING_LABELS) as TextEncoding[]).map(k => <option key={k} value={k}>{ENCODING_LABELS[k]}</option>)}
                  </select>
                </label>
              )}
              {parsed.sheetNames.length > 1 && (
                <label className="flex items-center gap-2 text-xs text-[#636c76]">גיליון
                  <select value={parsed.sheet} onChange={e => onSheet(e.target.value)} className={inputCls}>
                    {parsed.sheetNames.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2 text-xs text-[#636c76]">שורת כותרות
                <input type="number" min={1} max={Math.min(parsed.grid.length, 30)} value={parsed.headerRow + 1}
                  onChange={e => { const n = Number(e.target.value) - 1; if (n >= 0) setParsed({ ...parsed, headerRow: n }) }}
                  className={`${inputCls} w-20`} />
              </label>
              <span className="text-xs text-[#636c76]">{table.rows.length.toLocaleString()} שורות בקובץ · {table.headers.length} עמודות</span>
              {mappingSource && (
                <span className={`text-xs px-2 py-1 rounded-full ${mappingSource === 'saved' ? 'bg-[#dafbe1] text-[#116329]' : 'bg-[#ddf4ff] text-[#0550ae]'}`}>
                  {mappingSource === 'saved' ? 'המיפוי מהטעינה הקודמת' : 'מיפוי מוצע לפי שמות העמודות והתוכן'}
                </span>
              )}
            </div>

            {/* מיפוי שדות */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#f0f3f6] text-[#636c76] text-xs">
                    <th className="px-3 py-2 text-right border border-[#d1d9e0]">שדה במערכת</th>
                    <th className="px-3 py-2 text-right border border-[#d1d9e0]">עמודה בקובץ</th>
                    <th className="px-3 py-2 text-right border border-[#d1d9e0]">דוגמאות (אחרי סינון)</th>
                  </tr>
                </thead>
                <tbody>
                  {def.fields.map(f => {
                    const samples = filteredRows.slice(0, 3).map(r => fieldValue(r, f.key))
                    return (
                      <tr key={f.key}>
                        <td className="px-3 py-2 border border-[#d1d9e0] whitespace-nowrap">
                          {f.label} {f.required ? <span className="text-[#cf222e]">*</span> : <span className="text-[#8c959f] text-xs">(רשות)</span>}
                        </td>
                        <td className="px-3 py-2 border border-[#d1d9e0]">
                          <select value={mapping[f.key] ?? NONE}
                            onChange={e => setMapping(m => { const n = { ...m }; if (e.target.value) n[f.key] = e.target.value; else delete n[f.key]; return n })}
                            className={`${inputCls} w-full ${f.required && !mapping[f.key] ? 'border-[#cf222e]' : ''}`}>
                            <option value={NONE}>{f.required ? '— בחר עמודה —' : '— לא לטעון —'}</option>
                            {table.headers.map(h => <option key={h} value={h}>{h}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2 border border-[#d1d9e0] text-xs text-[#636c76]">
                          {mapping[f.key] ? samples.map((s, i) => <span key={i} className="inline-block ml-3">{s || '—'}</span>) : ''}
                          {f.kind === 'date' && mapping[f.key] && (
                            <span className="text-[10px] text-[#8c959f]"> (זוהה כ{dateOrders[f.key] === 'mdy' ? 'חודש/יום' : 'יום/חודש'})</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {authority && authorityStats && (
              <div className={`rounded-lg px-3 py-2 text-xs border ${authorityStats.kind === 'amhi-unmapped' || authorityStats.kind === 'no-amhi' ? 'bg-[#fff8c5] border-[#d4a72c] text-[#7d4e00]' : 'bg-[#ddf4ff] border-[#54aeff] text-[#0550ae]'}`}>
                <span className="font-semibold">מוטב הרשות: {authority.code} {authority.name}. </span>
                {authorityStats.kind === 'amhi-unmapped' && <>מפה את עמודת &quot;סמל מוטב&quot; — לפיה נקבעים גני הרשות לכל הקבצים.</>}
                {authorityStats.kind === 'amhi' && <>{authorityStats.mine.toLocaleString()} מתוך {authorityStats.total.toLocaleString()} שורות שייכות למוטב. כל השורות נשמרות; החישוב כולל רק את גני המוטב.</>}
                {authorityStats.kind === 'no-amhi' && <>אמח&quot;י של החודש עוד לא נטען (או בלי סמל מוטב) — אחרי טעינתו החישוב יסנן לגני המוטב.</>}
                {authorityStats.kind === 'rows' && (
                  <>
                    {authorityStats.mine.toLocaleString()} מתוך {authorityStats.total.toLocaleString()} שורות בגני המוטב לפי אמח&quot;י; השאר יוצאו מהחישוב.
                    {authorityStats.notInAmhi.length > 0 && (
                      <span className="block mt-1 text-[#9a6700]">
                        {authorityStats.notInAmhi.length} סמלים לא מופיעים באמח&quot;י (יופיעו בהערה בדוח):{' '}
                        {authorityStats.notInAmhi.slice(0, 12).map(x => `${x.code}${x.name ? ` ${x.name}` : ''} (${x.n})`).join(' · ')}
                        {authorityStats.notInAmhi.length > 12 ? ' …' : ''}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}

            <FiltersEditor headers={table.headers} rows={table.rows} filters={filters} onChange={setFilters} colIndex={colIndex} />

            <div className="flex items-center gap-3 flex-wrap">
              <button onClick={upload} disabled={busy || missingRequired.length > 0 || filteredRows.length === 0}
                className="px-5 py-2 bg-[#1a7f37] text-white rounded-lg text-sm font-semibold hover:bg-[#116329] disabled:opacity-50">
                {busy ? '⏳ טוען...' : `טען ${filteredRows.length.toLocaleString()} שורות לחודש ${fmtPeriod(period)}`}
              </button>
              <button onClick={() => setParsed(null)} className="px-3 py-2 text-sm border border-[#d1d9e0] rounded-lg text-[#636c76] hover:bg-[#f0f3f6]">ביטול</button>
              {missingRequired.length > 0 && <span className="text-xs text-[#cf222e]">חסר מיפוי: {missingRequired.map(f => f.label).join(', ')}</span>}
              {incompleteRows > 0 && <span className="text-xs text-[#9a6700]">{incompleteRows.toLocaleString()} שורות בלי ערך בשדה חובה ידולגו</span>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─── סינון שורות לפי ערכים ─────────────────────────────────────────────────────

function FiltersEditor({ headers, rows, filters, onChange, colIndex }: {
  headers: string[]
  rows: unknown[][]
  filters: RowFilter[]
  onChange: (f: RowFilter[]) => void
  colIndex: (h: string) => number
}) {
  const [search, setSearch] = useState<Record<number, string>>({})

  const distinct = useCallback((column: string) => {
    const i = colIndex(column)
    const counts = new Map<string, number>()
    if (i < 0) return []
    for (const r of rows) { const v = cellText(r[i]); counts.set(v, (counts.get(v) ?? 0) + 1) }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [rows, colIndex])

  const update = (idx: number, patch: Partial<RowFilter>) =>
    onChange(filters.map((f, i) => i === idx ? { ...f, ...patch } : f))

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-[#1f2328]">סינון שורות</span>
        <span className="text-xs text-[#636c76]">למשל רק בעלות &quot;עירית נתיבות&quot;, או סמל מוטב של הרשות. נשמר לטעינה הבאה.</span>
        <button onClick={() => onChange([...filters, { column: '', values: [] }])}
          className="text-xs px-2 py-1 border border-[#d1d9e0] rounded-lg text-[#0969da] hover:bg-[#ddf4ff]">+ הוסף סינון</button>
      </div>
      {filters.map((f, idx) => {
        const vals = f.column ? distinct(f.column) : []
        const q = (search[idx] ?? '').toLowerCase()
        const shown = vals.filter(([v]) => !q || v.toLowerCase().includes(q)).slice(0, MAX_FILTER_VALUES)
        return (
          <div key={idx} className="border border-[#d1d9e0] rounded-lg p-3 flex flex-col gap-2 bg-[#f6f8fa]">
            <div className="flex items-center gap-2 flex-wrap">
              <select value={f.column} onChange={e => update(idx, { column: e.target.value, values: [] })}
                className="bg-white border border-[#d1d9e0] rounded-lg px-2 py-1.5 text-sm">
                <option value="">— בחר עמודה —</option>
                {headers.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
              {f.column && (
                <>
                  <input value={search[idx] ?? ''} onChange={e => setSearch(s => ({ ...s, [idx]: e.target.value }))}
                    placeholder="חפש ערך..." className="bg-white border border-[#d1d9e0] rounded-lg px-2 py-1.5 text-sm w-48" />
                  <span className="text-xs text-[#636c76]">{f.values.length} ערכים נבחרו</span>
                </>
              )}
              <button onClick={() => onChange(filters.filter((_, i) => i !== idx))} className="text-xs text-[#cf222e] hover:underline mr-auto">הסר</button>
            </div>
            {f.column && (
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {shown.map(([v, n]) => {
                  const on = f.values.includes(v)
                  return (
                    <button key={v} onClick={() => update(idx, { values: on ? f.values.filter(x => x !== v) : [...f.values, v] })}
                      className={`text-xs px-2 py-1 rounded-full border ${on ? 'bg-[#0969da] text-white border-[#0969da]' : 'bg-white text-[#1f2328] border-[#d1d9e0] hover:bg-[#f0f3f6]'}`}>
                      {v || '(ריק)'} · {n.toLocaleString()}
                    </button>
                  )
                })}
                {vals.length > shown.length && <span className="text-xs text-[#8c959f]">חפש כדי לראות ערכים נוספים</span>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
