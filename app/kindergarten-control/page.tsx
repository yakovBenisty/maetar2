'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AgGridReact } from 'ag-grid-react'
import { ModuleRegistry, AllCommunityModule, type ColDef } from 'ag-grid-community'
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-alpine.css'
import { defaultColDefWithFilter } from '@/app/components/gridDefaults'
import { ChildrenGapPanel, TeachersGapPanel, AideGapPanel } from './GapPanels'
import type { KgReport, KgRow, StudentCheck, KgSettings, ExcludedKg, EntitlementCheck, EntitlementRow, EligibilityKind } from '@/lib/kindergarten-control'

ModuleRegistry.registerModules([AllCommunityModule])

// ─── Helpers ──────────────────────────────────────────────────────────────────

const FILE_LABELS: Record<string, string> = { itur: 'איתור תלמידים', mazevet: 'מצבת', amhi: 'אמח"י', shguim: 'שגויים' }

function currentPeriod(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const fmtPeriod = (p: string) => { const [y, m] = p.split('-'); return `${m}/${y}` }
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v * 100) / 100).toLocaleString('he-IL')

// ─── Summary card: שלושה מספרים כמו בדוח החודשי ──────────────────────────────────

function GapCard({ title, a, b, gap, note, children, onGapClick, active }: {
  title: string
  a: { label: string; value: number | null }
  b: { label: string; value: number | null }
  gap: number | null
  note?: string
  children?: React.ReactNode
  /** לחיצה על הפער פותחת את הפירוט */
  onGapClick?: () => void
  active?: boolean
}) {
  const gapColor = gap === null ? 'text-[#636c76]' : gap === 0 ? 'text-[#1a7f37]' : 'text-[#cf222e]'
  return (
    <div className={`bg-white border rounded-xl overflow-hidden flex flex-col ${active ? 'border-[#0969da] ring-1 ring-[#0969da]' : 'border-[#d1d9e0]'}`}>
      <div className="px-4 py-2.5 bg-[#f6f8fa] border-b border-[#d1d9e0] font-semibold text-sm text-[#1f2328]">{title}</div>
      <div className="grid grid-cols-3 text-center divide-x divide-x-reverse divide-[#d1d9e0]">
        {[a, b].map(x => (
          <div key={x.label} className="px-2 py-3">
            <p className="text-xs text-[#636c76]">{x.label}</p>
            <p className="text-2xl font-bold text-[#1f2328] mt-1">{fmt(x.value)}</p>
          </div>
        ))}
        {onGapClick && gap !== null ? (
          <button onClick={onGapClick} title="לחץ לפירוט הפער" className="px-2 py-3 hover:bg-[#f6f8fa] transition-colors">
            <p className="text-xs text-[#0969da]">פער · {active ? 'הסתר פירוט ▴' : 'פירוט ▾'}</p>
            <p className={`text-2xl font-bold mt-1 underline decoration-dotted underline-offset-4 ${gapColor}`}>{fmt(gap)}</p>
          </button>
        ) : (
          <div className="px-2 py-3">
            <p className="text-xs text-[#636c76]">פער</p>
            <p className={`text-2xl font-bold mt-1 ${gapColor}`}>{fmt(gap)}</p>
          </div>
        )}
      </div>
      {(note || children) && (
        <div className="px-4 py-2.5 border-t border-[#d1d9e0] text-xs text-[#636c76] flex flex-col gap-1">
          {note && <p className="text-[#9a6700]">{note}</p>}
          {children}
        </div>
      )}
    </div>
  )
}

// ─── פירוט ילדי סטייה / ילדי השלמה לפי גן, עם סימון זכאות ─────────────────────────

const KIND_LABELS: Record<EligibilityKind, string> = { deviation: 'ילדי סטייה', completion: 'ילדי השלמה' }
const fmtDate = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('he-IL') }

function EntitlementPanel({ kind, check, received, busy, onToggle, onClose }: {
  kind: EligibilityKind
  check: EntitlementCheck
  received: string
  busy: string
  onToggle: (kind: EligibilityKind, row: EntitlementRow) => void
  onClose: () => void
}) {
  const isCompletion = kind === 'completion'
  const th = 'px-2 py-1.5 text-right font-medium border-b border-[#d1d9e0]'
  const td = 'px-2 py-1 border-b border-[#eaeef2]'
  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <h2 className="font-semibold text-[#1f2328]">פירוט {KIND_LABELS[kind]} לפי גן ({check.rows.length})</h2>
        <span className="text-xs text-[#636c76]">
          גן שסומן &quot;לא זכאי&quot; לא נספר ב&quot;אמור להגיע&quot; ובפער. הסימון נשמר וחל על כל החודשים עד שמשנים אותו.
        </span>
        <button onClick={onClose} className="mr-auto text-xs text-[#636c76] hover:text-[#1f2328]">✕ סגור</button>
      </div>
      {check.rows.length === 0 ? (
        <p className="text-sm text-[#636c76]">אין גנים שעומדים בתנאי החישוב בחודש הזה.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="text-sm border-collapse w-full">
            <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
              <th className={th}>סמל</th>
              <th className={th}>גן</th>
              {isCompletion ? <>
                <th className={th}>משובצים באמח&quot;י</th>
                <th className={th}>מתוכם 5-6</th>
                <th className={th}>חלק 5-6</th>
              </> : <th className={th}>ילדים באיתור</th>}
              <th className={th}>אמור להגיע</th>
              <th className={th}>זכאות</th>
              <th className={th}>הערה</th>
              <th className={th}></th>
            </tr></thead>
            <tbody>
              {check.rows.map(r => {
                const key = `${kind}:${r.mosad_code}`
                return (
                  <tr key={r.mosad_code} className={r.eligible ? '' : 'bg-[#f6f8fa] text-[#8c959f]'}>
                    <td className={`${td} font-mono`}>{r.mosad_code}</td>
                    <td className={td}>{r.mosad_name || '—'}</td>
                    {isCompletion ? <>
                      <td className={td}>{r.children}</td>
                      <td className={td}>{r.hova ?? '—'}</td>
                      <td className={td}>{r.share === null ? '—' : `${Math.round(r.share * 100)}%`}</td>
                    </> : <td className={td}>{r.children}</td>}
                    <td className={`${td} font-semibold ${r.eligible ? '' : 'line-through'}`}>{fmt(r.expected)}</td>
                    <td className={td}>
                      {r.eligible
                        ? <span className="text-[#1a7f37]">זכאי</span>
                        : <span className="text-[#cf222e] font-semibold">לא זכאי</span>}
                    </td>
                    <td className={`${td} text-xs`}>
                      {r.mark && <>{r.mark.note && <span>{r.mark.note} · </span>}<span className="text-[#8c959f]">{r.mark.updated_by} {fmtDate(r.mark.updated_at)}</span></>}
                    </td>
                    <td className={td}>
                      <button disabled={busy === key} onClick={() => onToggle(kind, r)}
                        className="text-xs px-2 py-1 border border-[#d1d9e0] rounded-md hover:bg-[#f0f3f6] disabled:opacity-50 whitespace-nowrap">
                        {busy === key ? 'שומר...' : r.eligible ? 'סמן לא זכאי' : 'החזר לזכאי'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="text-xs text-[#1f2328]">
              <tr><td className="px-2 pt-2" colSpan={isCompletion ? 5 : 3}>אמור להגיע (גנים זכאים)</td><td className="px-2 pt-2 font-bold">{fmt(check.expected)}</td><td colSpan={3} /></tr>
              {check.excluded_count > 0 && <tr className="text-[#8c959f]"><td className="px-2" colSpan={isCompletion ? 5 : 3}>סומנו לא זכאים ({check.excluded_count} גנים) — לא נספרים</td><td className="px-2">{fmt(check.excluded_expected)}</td><td colSpan={3} /></tr>}
              <tr><td className="px-2" colSpan={isCompletion ? 5 : 3}>התקבל ב-{received}</td><td className="px-2 font-bold">{fmt(check.received)}</td><td colSpan={3} /></tr>
              <tr><td className="px-2" colSpan={isCompletion ? 5 : 3}>פער</td><td className={`px-2 font-bold ${check.gap === null ? '' : check.gap === 0 ? 'text-[#1a7f37]' : 'text-[#cf222e]'}`}>{fmt(check.gap)}</td><td colSpan={3} /></tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

// ─── הערת סינון לפי מוטב הרשות ────────────────────────────────────────────────

function ExcludedTable({ rows, showOwner }: { rows: ExcludedKg[]; showOwner: boolean }) {
  return (
    <table className="text-xs border-collapse mt-1">
      <thead><tr className="text-[#636c76]">
        <th className="px-2 py-1 text-right border-b border-[#d4a72c]">סמל</th>
        <th className="px-2 py-1 text-right border-b border-[#d4a72c]">שם</th>
        <th className="px-2 py-1 text-right border-b border-[#d4a72c]">תלמידים באיתור</th>
        {showOwner && <th className="px-2 py-1 text-right border-b border-[#d4a72c]">מוטב באמח&quot;י</th>}
      </tr></thead>
      <tbody>
        {rows.map(e => (
          <tr key={e.mosad_code}>
            <td className="px-2 py-0.5 font-mono">{e.mosad_code}</td>
            <td className="px-2 py-0.5">{e.mosad_name || '—'}</td>
            <td className="px-2 py-0.5">{e.students.toLocaleString()}</td>
            {showOwner && <td className="px-2 py-0.5">{[e.owner_code, e.owner_name].filter(Boolean).join(' ') || '—'}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function SummaryRow({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border border-[#d4a72c] rounded-lg bg-white/40">
      <div className="flex items-center gap-3 px-3 py-1.5">
        <span className="flex-1">{summary}</span>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="shrink-0 text-xs px-2 py-0.5 rounded border border-[#d4a72c] hover:bg-[#fff1a8]">
          {open ? '▴ צמצם' : '▾ הרחב'}
        </button>
      </div>
      {open && <div className="px-3 pb-2">{children}</div>}
    </div>
  )
}

function ScopeNotice({ scope, hasAmhi }: { scope: KgReport['scope']; hasAmhi: boolean }) {
  const who = `${scope.authority_code} ${scope.authority_name}`
  if (!hasAmhi) return null
  if (!scope.amhi_has_mutav) {
    return (
      <div className="bg-[#ffebe9] border border-[#cf222e] rounded-xl px-4 py-3 text-sm text-[#cf222e]">
        בקובץ אמח&quot;י שנטען לא מופה &quot;סמל מוטב&quot;, ולכן אי אפשר לזהות את גני המוטב {who} — כל הגנים והתלמידים נכנסו לחישוב.
        טען את אמח&quot;י מחדש ומפה את עמודת &quot;סמל מוטב בגנים&quot;. <a href="/authority-files" className="underline">לטעינה</a>
      </div>
    )
  }
  const excludedStudents = [...scope.not_in_amhi, ...scope.other_owner].reduce((t, e) => t + e.students, 0)
  return (
    <div className="flex flex-col gap-2">
      <div className="bg-[#ddf4ff] border border-[#54aeff] rounded-xl px-4 py-2.5 text-sm text-[#0550ae]">
        החישוב כולל רק את {scope.authority_kindergartens} גני המוטב <strong>{who}</strong> לפי אמח&quot;י
        (מתוך {scope.amhi_total.toLocaleString()} שורות בקובץ). איתור: {scope.itur_kept.toLocaleString()} מתוך {scope.itur_total.toLocaleString()} תלמידים
        {scope.shguim_total > 0 && <> · שגויים: {scope.shguim_kept.toLocaleString()} מתוך {scope.shguim_total.toLocaleString()}</>}.
      </div>
      {(scope.not_in_amhi.length > 0 || scope.other_owner.length > 0) && (
        <div className="bg-[#fff8c5] border border-[#d4a72c] rounded-xl px-4 py-3 text-sm text-[#7d4e00] flex flex-col gap-2">
          <p className="font-semibold">הערה: {excludedStudents.toLocaleString()} תלמידים באיתור רשומים בסמלים שהוצאו מהחישוב</p>
          {scope.not_in_amhi.length > 0 && (
            <SummaryRow summary={<>סמלים באיתור שלא מופיעים בקובץ אמח&quot;י: <strong>{scope.not_in_amhi.length}</strong> גנים, <strong>{scope.not_in_amhi.reduce((t, e) => t + e.students, 0).toLocaleString()}</strong> תלמידים</>}>
              <p className="text-xs">ייתכן גן שהמשרד עוד לא קלט, או סמל שגוי באיתור.</p>
              <ExcludedTable rows={scope.not_in_amhi} showOwner={false} />
            </SummaryRow>
          )}
          {scope.other_owner.length > 0 && (
            <SummaryRow summary={<>סמלים שבאמח&quot;י משויכים למוטב אחר: <strong>{scope.other_owner.length}</strong> גנים, <strong>{scope.other_owner.reduce((t, e) => t + e.students, 0).toLocaleString()}</strong> תלמידים</>}>
              <ExcludedTable rows={scope.other_owner} showOwner={true} />
            </SummaryRow>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function KindergartenControlPage() {
  const [period, setPeriod] = useState('')
  const [report, setReport] = useState<KgReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [onlyIssues, setOnlyIssues] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draft, setDraft] = useState<KgSettings | null>(null)
  const [openPanel, setOpenPanel] = useState<EligibilityKind | 'children' | 'teachers' | 'aide' | null>(null)
  const togglePanel = (p: NonNullable<typeof openPanel>) => setOpenPanel(o => (o === p ? null : p))
  const [busy, setBusy] = useState('')

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('period')
    setPeriod(p && /^\d{4}-\d{2}$/.test(p) ? p : currentPeriod())
  }, [])

  const load = useCallback(async (p: string) => {
    if (!p) return
    setLoading(true); setError('')
    try {
      const d = await fetch(`/api/kindergarten-control?period=${p}`, { cache: 'no-store' }).then(r => r.json())
      if (!d?.ok) throw new Error(d?.error ?? 'שגיאה')
      setReport(d.report)
      setDraft(d.report.settings)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה'); setReport(null)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!period) return
    window.history.replaceState(null, '', `?period=${period}`)
    load(period)
  }, [period, load])

  const saveSettings = async () => {
    if (!draft) return
    await fetch('/api/kindergarten-control', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) })
    setSettingsOpen(false)
    load(period)
  }

  const toggleEligibility = async (kind: EligibilityKind, row: EntitlementRow) => {
    const name = `${row.mosad_name || ''} (${row.mosad_code})`.trim()
    let note = ''
    if (row.eligible) {
      const r = window.prompt(`סימון הגן ${name} כלא זכאי ל${KIND_LABELS[kind]}.\nסיבה (לא חובה):`, '')
      if (r === null) return
      note = r
    } else if (!window.confirm(`להחזיר את הגן ${name} לזכאי ל${KIND_LABELS[kind]}?`)) return
    setBusy(`${kind}:${row.mosad_code}`)
    try {
      const d = await fetch('/api/kindergarten-control/eligibility', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, mosad_code: row.mosad_code, eligible: !row.eligible, note }),
      }).then(r => r.json()).catch(() => null)
      if (!d?.ok) { setError(d?.error ?? 'שגיאה בשמירת הזכאות'); return }
      await load(period)
    } finally { setBusy('') }
  }

  const missingFiles = report ? Object.entries(report.files).filter(([, v]) => !v).map(([k]) => FILE_LABELS[k]) : []
  const hasItur = !!report?.files.itur

  // ── טבלת גנים ─────────────────────────────────────────────────────────────
  const kgRows = useMemo(() => {
    if (!report) return []
    return onlyIssues
      ? report.kindergartens.filter(k =>
          k.wrong_students > 0 || k.not_in_mazevet > 0 || k.other_kg_in_mazevet > 0 ||
          k.deviation_entitlement > 0 || k.aide_eligible !== k.mazevet_trom_over || !k.in_itur || !k.in_amhi)
      : report.kindergartens
  }, [report, onlyIssues])

  const kgCols = useMemo<ColDef<KgRow>[]>(() => [
    { field: 'mosad_name', headerName: 'גן', minWidth: 150, pinned: 'right' },
    { field: 'mosad_code', headerName: 'סמל', width: 95 },
    { field: 'sug_hinuch', headerName: 'סוג חינוך', width: 100 },
    { field: 'itur_total', headerName: 'איתור', width: 85, type: 'numericColumn' },
    { field: 'itur_age3', headerName: 'גיל 3', width: 80, type: 'numericColumn' },
    { field: 'itur_age4', headerName: 'גיל 4', width: 80, type: 'numericColumn' },
    { field: 'itur_hova', headerName: 'חובה', width: 80, type: 'numericColumn' },
    { field: 'mazevet_total', headerName: 'מצבת', width: 85, type: 'numericColumn' },
    { field: 'mazevet_trom', headerName: 'מצבת טרום', width: 100, type: 'numericColumn' },
    { field: 'mazevet_hova', headerName: 'מצבת חובה', width: 100, type: 'numericColumn' },
    { field: 'amhi_34', headerName: 'אמח"י 3-4', width: 95, type: 'numericColumn' },
    { field: 'amhi_56', headerName: 'אמח"י 5-6', width: 95, type: 'numericColumn' },
    { field: 'deviation_entitlement', headerName: 'זכאות סטייה', width: 105, type: 'numericColumn' },
    {
      headerName: 'סייעת שנייה', width: 120,
      valueGetter: p => p.data ? (p.data.aide_eligible ? (p.data.mazevet_trom_over ? 'זכאי' : 'זכאי (אמח"י בלבד)') : (p.data.mazevet_trom_over ? 'מצבת בלבד' : '')) : '',
      cellStyle: p => (p.data && p.data.aide_eligible !== p.data.mazevet_trom_over ? { color: '#9a6700', fontWeight: 600 } : null) as never,
    },
    { field: 'wrong_students', headerName: 'שגויים', width: 85, type: 'numericColumn', cellStyle: p => (p.value > 0 ? { color: '#cf222e', fontWeight: 700 } : null) as never },
    { field: 'not_in_mazevet', headerName: 'לא במצבת', width: 95, type: 'numericColumn', cellStyle: p => (p.value > 0 ? { color: '#cf222e' } : null) as never },
    { field: 'other_kg_in_mazevet', headerName: 'בגן אחר במצבת', width: 115, type: 'numericColumn', cellStyle: p => (p.value > 0 ? { color: '#cf222e' } : null) as never },
    { headerName: 'הערה', minWidth: 150, valueGetter: p => !p.data ? '' : !p.data.in_itur ? 'אין תלמידים באיתור' : !p.data.in_amhi ? 'לא מופיע באמח"י' : '' },
  ], [])

  // ── תלמידים עם בעיה ───────────────────────────────────────────────────────
  const problemStudents = useMemo(
    () => (report?.students ?? []).filter(s => s.errors.length > 0 || s.status !== 'תקין')
      .sort((a, b) => a.mosad_name.localeCompare(b.mosad_name, 'he')),
    [report],
  )

  const stCols = useMemo<ColDef<StudentCheck>[]>(() => [
    { field: 'mosad_name', headerName: 'גן', minWidth: 140 },
    { field: 'mosad_code', headerName: 'סמל', width: 95 },
    { field: 'student_id', headerName: 'ת"ז', width: 110 },
    { field: 'first_name', headerName: 'שם פרטי', width: 110 },
    { field: 'last_name', headerName: 'שם משפחה', width: 110 },
    { field: 'birth_date', headerName: 'תאריך לידה', width: 110 },
    { field: 'age_group', headerName: 'קבוצת גיל', width: 95 },
    { field: 'status', headerName: 'מצבת', width: 120, cellStyle: p => (p.value !== 'תקין' ? { color: '#cf222e', fontWeight: 600 } : null) as never },
    { field: 'mazevet_mosad', headerName: 'גן במצבת', width: 100 },
    { headerName: 'שגיאה בקובץ השגויים', minWidth: 300, flex: 1, valueGetter: p => p.data?.errors.join(' | ') ?? '' },
  ], [])

  const exportExcel = async () => {
    if (!report) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const st = problemStudents.map(s => ({
      'גן': s.mosad_name, 'סמל מוסד': s.mosad_code, 'ת"ז': s.student_id, 'שם פרטי': s.first_name, 'שם משפחה': s.last_name,
      'תאריך לידה': s.birth_date, 'קבוצת גיל': s.age_group, 'סטטוס מצבת': s.status, 'גן במצבת': s.mazevet_mosad ?? '',
      'שגיאה': s.errors.join(' | '),
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(st), 'תלמידים לבדיקה')
    const kg = report.kindergartens.map(k => ({
      'גן': k.mosad_name, 'סמל מוסד': k.mosad_code, 'סוג חינוך': k.sug_hinuch,
      'איתור': k.itur_total, 'גיל 3': k.itur_age3, 'גיל 4': k.itur_age4, 'חובה': k.itur_hova,
      'מצבת': k.mazevet_total, 'מצבת טרום': k.mazevet_trom, 'מצבת חובה': k.mazevet_hova,
      'אמח"י 3-4': k.amhi_34 ?? '', 'אמח"י 5-6': k.amhi_56 ?? '',
      'זכאות ילדי סטייה': k.deviation_entitlement, 'זכאי לסייעת שנייה (אמח"י)': k.aide_eligible ? 'כן' : '',
      'שגויים': k.wrong_students, 'לא במצבת': k.not_in_mazevet, 'בגן אחר במצבת': k.other_kg_in_mazevet,
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kg), 'גנים')
    const excluded = [
      ...report.scope.not_in_amhi.map(e => ({ 'סיבה': 'לא מופיע באמח"י', 'סמל מוסד': e.mosad_code, 'שם': e.mosad_name, 'תלמידים באיתור': e.students, 'מוטב באמח"י': '' })),
      ...report.scope.other_owner.map(e => ({ 'סיבה': 'משויך למוטב אחר', 'סמל מוסד': e.mosad_code, 'שם': e.mosad_name, 'תלמידים באיתור': e.students, 'מוטב באמח"י': [e.owner_code, e.owner_name].filter(Boolean).join(' ') })),
    ]
    if (excluded.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(excluded), 'סמלים מחוץ לחישוב')
    for (const kind of ['deviation', 'completion'] as EligibilityKind[]) {
      const rows = report.checks[kind].rows.map(r => ({
        'סמל מוסד': r.mosad_code, 'גן': r.mosad_name,
        ...(kind === 'completion'
          ? { 'משובצים באמח"י': r.children, 'מתוכם 5-6': r.hova ?? '', 'חלק 5-6': r.share ?? '' }
          : { 'ילדים באיתור': r.children }),
        'אמור להגיע': r.expected, 'זכאות': r.eligible ? 'זכאי' : 'לא זכאי',
        'הערה': r.mark?.note ?? '', 'עודכן ע"י': r.mark?.updated_by ?? '', 'תאריך עדכון': r.mark ? fmtDate(r.mark.updated_at) : '',
      }))
      if (rows.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), KIND_LABELS[kind])
    }
    const gd = report.gap_details
    const sheet = (rows: Record<string, unknown>[], name: string) => { if (rows.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name) }
    sheet(gd.children.streams.filter(r => r.itur > 0 || (r.amhi ?? 0) > 0 || r.mitar !== null).map(r => ({
      'סוג חינוך': r.sug, 'גיל': r.age, 'זרם': r.stream, 'איתור': r.itur, 'אמח"י': r.amhi ?? '', 'מיתר': r.mitar ?? '',
      'איתור פחות מיתר': r.itur - (r.mitar ?? 0), 'תת-נושאים במיתר': r.mitar_labels.join(' · '),
    })), 'פער קליטה - זרמים')
    sheet(gd.children.kindergartens.map(k => ({
      'סמל מוסד': k.mosad_code, 'גן': k.mosad_name, 'סוג חינוך': k.sug_hinuch, 'פיקוח': k.pikuach,
      'איתור 3-4': k.itur_34, 'אמח"י 3-4': k.amhi_34 ?? '', 'איתור 5-6': k.itur_56, 'אמח"י 5-6': k.amhi_56 ?? '', 'הפרש': k.diff,
    })), 'פער קליטה - גנים')
    sheet(gd.children.students.map(i => ({
      'סיבה': i.reason, 'מתוקצב': i.not_budgeted ? 'לא' : '', 'גן': i.mosad_name, 'סמל מוסד': i.mosad_code, 'ת"ז': i.student_id,
      'שם פרטי': i.first_name, 'שם משפחה': i.last_name, 'תאריך לידה': i.birth_date, 'קבוצת גיל': i.age_group, 'הסבר': i.detail,
    })), 'פער קליטה - ילדים')
    sheet(gd.teachers.streams.map(r => ({ 'זרם': r.stream || 'כל הגנים', 'גנים (נדרש)': r.required ?? '', 'משרות GY033 (בפועל)': r.actual ?? '', 'שורות GY033': r.labels.join(' · ') })), 'גננות - זרמים')
    sheet(gd.aide.map(r => ({
      'סמל מוסד': r.mosad_code, 'גן': r.mosad_name, 'משובצים 3-4 באמח"י': r.amhi_34 ?? '', 'טרום במצבת': r.mazevet_trom ?? '', 'יחידות במוכרים': r.units, 'מצב': r.status,
    })), 'סייעת שנייה - סמלים')
    XLSX.writeFile(wb, `בקרת_גנים_${report.period}.xlsx`)
  }

  const sum = report?.summary
  const inputCls = 'bg-white border border-[#d1d9e0] text-[#1f2328] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#0969da]'

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-[#1f2328] mb-1">בקרת גני ילדים</h1>
          <p className="text-[#636c76] text-sm">ילדים ברשות מול מתוקצבים, חיוב גננות, סייעת שנייה, ילדי סטייה וילדי השלמה — מקבצי הרשות מול קבצי המיתר של אותו חודש.</p>
        </div>
        <div className="flex items-end gap-2 flex-wrap">
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">חודש</label>
            <input type="month" value={period} onChange={e => e.target.value && setPeriod(e.target.value)} className={inputCls} />
          </div>
          <a href={`/authority-files`} className="px-3 py-2 text-sm border border-[#d1d9e0] rounded-lg text-[#0969da] hover:bg-[#ddf4ff]">📁 טעינת קבצים</a>
          <button onClick={() => setSettingsOpen(o => !o)} className="px-3 py-2 text-sm border border-[#d1d9e0] rounded-lg text-[#636c76] hover:bg-[#f0f3f6]">⚙️ הגדרות</button>
          <button onClick={exportExcel} disabled={!report || !hasItur} className="px-3 py-2 text-sm bg-[#1a7f37] text-white rounded-lg hover:bg-[#116329] disabled:opacity-50">📥 Excel</button>
        </div>
      </div>

      {settingsOpen && draft && (
        <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex items-end gap-4 flex-wrap">
          {([
            ['deviation_class_size', 'תקן ילדים בגן מיוחד (זכאות סטייה = התקן פחות הילדים)'],
            ['completion_class_size', 'סף ילדי השלמה (גן רגיל מתחת לסף מושלם עד אליו)'],
            ['aide_threshold', 'סף משובצים 3-4 לזכאות לסייעת שנייה'],
            ['aide_topic', 'קוד נושא סייעת שנייה (מוכרים)'],
          ] as ['deviation_class_size' | 'completion_class_size' | 'aide_threshold' | 'aide_topic', string][]).map(([k, label]) => (
            <div key={k}>
              <label className="block text-xs text-[#636c76] mb-1.5 font-medium">{label}</label>
              <input type="number" value={draft[k]} onChange={e => setDraft({ ...draft, [k]: Number(e.target.value) })} className={`${inputCls} w-32`} />
            </div>
          ))}
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">סמל מוטב הרשות (מאמח&quot;י)</label>
            <input value={draft.authority_code} onChange={e => setDraft({ ...draft, authority_code: e.target.value.replace(/\D/g, '') })} className={`${inputCls} w-32`} />
          </div>
          <div>
            <label className="block text-xs text-[#636c76] mb-1.5 font-medium">שם המוטב</label>
            <input value={draft.authority_name} onChange={e => setDraft({ ...draft, authority_name: e.target.value })} className={`${inputCls} w-44`} />
          </div>
          <button onClick={saveSettings} className="px-4 py-2 text-sm bg-[#0969da] text-white rounded-lg hover:bg-[#0550ae]">שמור וחשב מחדש</button>
        </div>
      )}

      {error && <div className="bg-[#ffebe9] border border-[#cf222e] rounded-xl px-4 py-3 text-[#cf222e] text-sm">{error}</div>}
      {loading && <div className="text-sm text-[#636c76]">⏳ מחשב...</div>}

      {report && (
        <>
          <div className="flex items-center gap-2 flex-wrap text-xs">
            {Object.entries(report.files).map(([k, v]) => (
              <span key={k} className={`px-2 py-1 rounded-full border ${v ? 'border-[#1a7f37] text-[#116329] bg-[#dafbe1]' : 'border-[#d4a72c] text-[#9a6700] bg-[#fff8c5]'}`}>
                {v ? '✅' : '⚠️'} {FILE_LABELS[k]}{v ? ` · ${v.rows.toLocaleString()}` : ' · לא נטען'}
              </span>
            ))}
            <span className="text-[#636c76]">שנת לימודים {report.school_year_start}–{report.school_year_start + 1}</span>
          </div>

          {missingFiles.length > 0 && (
            <div className="bg-[#fff8c5] border border-[#d4a72c] rounded-xl px-4 py-3 text-sm text-[#9a6700]">
              חסרים קבצים לחודש {fmtPeriod(report.period)}: {missingFiles.join(', ')}. החישובים שתלויים בהם מוצגים חלקית.{' '}
              <a href="/authority-files" className="underline">לטעינה</a>
            </div>
          )}

          <ScopeNotice scope={report.scope} hasAmhi={!!report.files.amhi} />

          {sum && (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
              <GapCard title="1.1 פערי קליטה"
                a={{ label: 'ילדים ברשות', value: hasItur ? sum.children.authority : null }}
                b={{ label: 'ילדים מתוקצבים', value: sum.children.budgeted }}
                gap={hasItur ? sum.children.gap : null}
                onGapClick={() => togglePanel('children')} active={openPanel === 'children'}
                note={sum.children.budgeted === null ? 'קבצי GY003/GY019 של החודש לא נמצאו' : undefined}>
                <p>מתוקצבים: GY003 {fmt(sum.children.budgeted_gy003)} + ילדי חובה GY019 {fmt(sum.children.budgeted_gy019_hova)}</p>
                {!!sum.children.completion && <p>ילדי השלמה ב-GY003: {fmt(sum.children.completion)} — תוספת תקציבית לגנים קטנים, לא ילדים רשומים; לא נספרים במתוקצבים ובפער</p>}
                {hasItur && <p><strong className="text-[#cf222e]">{sum.children.wrong_kindergartens}</strong> גנים שגויים · <strong className="text-[#cf222e]">{sum.children.wrong_students}</strong> ילדים שגויים</p>}
                {hasItur && report.files.mazevet && <p>{sum.children.not_in_mazevet} לא במצבת · {sum.children.other_kg_in_mazevet} רשומים במצבת בגן אחר</p>}
                {report.errors_outside_itur > 0 && <p>{report.errors_outside_itur} שגויים נוספים שאינם תלמידים באיתור</p>}
              </GapCard>

              <GapCard title="1.2 חיוב גננות"
                a={{ label: 'חיוב גננות נדרש', value: sum.teachers.required }}
                b={{ label: 'חיוב גננות בפועל', value: sum.teachers.actual }}
                gap={sum.teachers.gap}
                onGapClick={() => togglePanel('teachers')} active={openPanel === 'teachers'}
                note={sum.teachers.actual === null ? 'קובץ GY033 של החודש לא נמצא' : undefined}>
                <p>נדרש = מספר הגנים {sum.teachers.required_source === 'amhi' ? 'באמח"י' : sum.teachers.required_source === 'itur' ? 'באיתור' : ''} (גננת לכל גן) · בפועל = משרות מדווחות ב-GY033 + קיזוז גננות חרדי</p>
                {sum.teachers.rows.map(r => (
                  <p key={r.label}>{r.label}: {fmt(r.reported)} מדווחות − {fmt(r.hova)} בגני חובה = חיוב {fmt(Math.abs(r.net))} משרות</p>
                ))}
                {sum.teachers.charge_amount !== null && <p>סה&quot;כ חיוב בנושא 33: {fmt(sum.teachers.charged_positions)} משרות · {Math.round(sum.teachers.charge_amount).toLocaleString('he-IL')} ₪</p>}
              </GapCard>

              <GapCard title="1.3 סייעת שנייה"
                a={{ label: 'גנים זכאים', value: report.files.amhi ? sum.aide.eligible : null }}
                b={{ label: 'גנים מתוקצבים', value: sum.aide.budgeted }}
                gap={report.files.amhi ? sum.aide.gap : null}
                onGapClick={() => togglePanel('aide')} active={openPanel === 'aide'}>
                <p>זכאי = {report.settings.aide_threshold} ומעלה משובצים בגילאי 3-4 באמח&quot;י · מתוקצבים = יחידות נושא {report.settings.aide_topic} במוכרים</p>
                <p>תלמידי טרום בגנים הזכאים: אמח&quot;י {fmt(sum.aide.amhi_trom_students)} · מצבת {fmt(sum.aide.mazevet_trom_students)} ({sum.aide.mazevet_eligible} גנים)</p>
              </GapCard>

              <GapCard title="1.4 ילדי סטייה"
                a={{ label: 'אמור להגיע', value: hasItur && report.files.amhi ? report.checks.deviation.expected : null }}
                b={{ label: 'התקבל (GY019)', value: report.checks.deviation.received }}
                gap={hasItur && report.files.amhi ? report.checks.deviation.gap : null}
                onGapClick={() => togglePanel('deviation')} active={openPanel === 'deviation'}>
                <p>לכל גן מיוחד ({sum.deviation.special_kindergartens} גנים): {report.settings.deviation_class_size} פחות מספר הילדים באיתור · התקבל = ילדי סטייה ב-GY019</p>
                {report.checks.deviation.excluded_count > 0 && <p>{report.checks.deviation.excluded_count} גנים סומנו לא זכאים ({fmt(report.checks.deviation.excluded_expected)}) — לא נספרים בפער</p>}
                {hasItur && report.files.amhi && <button onClick={() => togglePanel('deviation')} className="self-start text-[#0969da] hover:underline">{openPanel === 'deviation' ? '▴ הסתר פירוט' : '▾ פירוט לפי גן וסימון זכאות'}</button>}
              </GapCard>

              <GapCard title="1.5 ילדי השלמה"
                a={{ label: 'אמור להגיע (הערכה)', value: report.files.amhi ? report.checks.completion.expected : null }}
                b={{ label: 'התקבל (GY003)', value: report.checks.completion.received }}
                gap={report.files.amhi ? report.checks.completion.gap : null}
                onGapClick={() => togglePanel('completion')} active={openPanel === 'completion'}
                note={report.checks.completion.received === null ? 'קובץ GY003 של החודש לא נמצא' : undefined}>
                <p>גן רגיל עם פחות מ-{report.settings.completion_class_size} משובצים באמח&quot;י ולפחות מחציתם בגילאי 5-6: ({report.settings.completion_class_size} פחות המשובצים) × חלק ילדי 5-6 · {report.checks.completion.rows.length} גנים</p>
                <p>הערכה לפי אוגדן התקצוב — המספר המחייב הוא האישור במערכת &quot;סידור גנים – ילדי השלמה&quot;. גן שלא אושר אפשר לסמן כלא זכאי.</p>
                {report.checks.completion.excluded_count > 0 && <p>{report.checks.completion.excluded_count} גנים סומנו לא זכאים ({fmt(report.checks.completion.excluded_expected)}) — לא נספרים בפער</p>}
                {report.files.amhi && <button onClick={() => togglePanel('completion')} className="self-start text-[#0969da] hover:underline">{openPanel === 'completion' ? '▴ הסתר פירוט' : '▾ פירוט לפי גן וסימון זכאות'}</button>}
              </GapCard>
            </div>
          )}

          {(openPanel === 'deviation' || openPanel === 'completion') && (
            <EntitlementPanel kind={openPanel} check={report.checks[openPanel]}
              received={openPanel === 'deviation' ? 'GY019' : 'GY003'}
              busy={busy} onToggle={toggleEligibility} onClose={() => setOpenPanel(null)} />
          )}
          {openPanel === 'children' && <ChildrenGapPanel report={report} onClose={() => setOpenPanel(null)} />}
          {openPanel === 'teachers' && <TeachersGapPanel report={report} onClose={() => setOpenPanel(null)} />}
          {openPanel === 'aide' && <AideGapPanel report={report} onClose={() => setOpenPanel(null)} />}

          {hasItur && (
            <>
              <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="font-semibold text-[#1f2328]">תלמידים לבדיקה ({problemStudents.length.toLocaleString()})</h2>
                  <span className="text-xs text-[#636c76]">מופיעים בקובץ השגויים, לא רשומים במצבת, או רשומים במצבת בגן אחר</span>
                </div>
                {problemStudents.length === 0 ? (
                  <p className="text-sm text-[#1a7f37]">✅ כל התלמידים באיתור תקינים</p>
                ) : (
                  <div className="ag-theme-alpine" style={{ height: Math.min(460, 60 + problemStudents.length * 42) }}>
                    <AgGridReact<StudentCheck> theme="legacy" rowData={problemStudents} columnDefs={stCols} enableRtl defaultColDef={defaultColDefWithFilter} />
                  </div>
                )}
              </div>

              <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="font-semibold text-[#1f2328]">גנים ({kgRows.length} מתוך {report.kindergartens.length})</h2>
                  <label className="flex items-center gap-1.5 text-xs text-[#636c76] cursor-pointer">
                    <input type="checkbox" checked={onlyIssues} onChange={e => setOnlyIssues(e.target.checked)} className="accent-[#0969da]" />
                    רק גנים עם פער, שגויים, זכאות לסטייה או אי-התאמה בין המקורות
                  </label>
                </div>
                <div className="ag-theme-alpine" style={{ height: 520 }}>
                  <AgGridReact<KgRow> theme="legacy" rowData={kgRows} columnDefs={kgCols} enableRtl defaultColDef={defaultColDefWithFilter} />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
