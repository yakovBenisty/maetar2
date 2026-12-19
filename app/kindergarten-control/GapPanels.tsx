'use client'

import { useMemo, useState } from 'react'
import { AgGridReact } from 'ag-grid-react'
import type { ColDef } from 'ag-grid-community'
import { defaultColDefWithFilter } from '@/app/components/gridDefaults'
import type { KgReport, ChildIssue, StreamRow } from '@/lib/kindergarten-control'

// פאנלים שנפתחים בלחיצה על הפער בכרטיסים 1.1–1.3 (סטייה והשלמה — EntitlementPanel בדף).

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : (Math.round(v * 100) / 100).toLocaleString('he-IL'))
const diffCls = (v: number | null) => (v === null ? '' : v === 0 ? 'text-[#1a7f37]' : 'text-[#cf222e] font-semibold')
const th = 'px-2 py-1.5 text-right font-medium border-b border-[#d1d9e0] whitespace-nowrap'
const td = 'px-2 py-1 border-b border-[#eaeef2]'

function Shell({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-4 flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap">
        <h2 className="font-semibold text-[#1f2328]">{title}</h2>
        {subtitle && <span className="text-xs text-[#636c76]">{subtitle}</span>}
        <button onClick={onClose} className="mr-auto text-xs text-[#636c76] hover:text-[#1f2328]">✕ סגור</button>
      </div>
      {children}
    </div>
  )
}

const H3 = ({ children }: { children: React.ReactNode }) => <h3 className="text-sm font-semibold text-[#1f2328]">{children}</h3>

// ─── 1.1 פערי קליטה ─────────────────────────────────────────────────────────────

export function ChildrenGapPanel({ report, onClose }: { report: KgReport; onClose: () => void }) {
  const d = report.gap_details.children
  const c = report.summary.children
  const streams = d.streams.filter(r => r.itur > 0 || (r.amhi ?? 0) > 0 || r.mitar !== null)
  const tot = (f: (r: StreamRow) => number | null) => streams.reduce((t, r) => t + (f(r) ?? 0), 0)
  const [reason, setReason] = useState('')
  const reasons = useMemo(() => {
    const m = new Map<string, { count: number; not_budgeted: boolean }>()
    for (const i of d.students) m.set(i.reason, { count: (m.get(i.reason)?.count ?? 0) + 1, not_budgeted: i.not_budgeted })
    return [...m.entries()]
  }, [d.students])
  const rows = reason ? d.students.filter(i => i.reason === reason) : d.students
  const cols = useMemo<ColDef<ChildIssue>[]>(() => [
    { field: 'reason', headerName: 'סיבה', width: 130, cellStyle: p => (p.data?.not_budgeted ? { color: '#cf222e', fontWeight: 600 } : null) as never },
    { headerName: 'מתוקצב?', width: 95, valueGetter: p => (p.data?.not_budgeted ? 'לא מתוקצב' : '') },
    { field: 'mosad_name', headerName: 'גן', minWidth: 120 },
    { field: 'mosad_code', headerName: 'סמל', width: 90 },
    { field: 'student_id', headerName: 'ת"ז', width: 105 },
    { field: 'first_name', headerName: 'שם פרטי', width: 100 },
    { field: 'last_name', headerName: 'שם משפחה', width: 100 },
    { field: 'birth_date', headerName: 'תאריך לידה', width: 105 },
    { field: 'age_group', headerName: 'קבוצת גיל', width: 90 },
    { field: 'detail', headerName: 'הסבר', minWidth: 300, flex: 1 },
  ], [])

  return (
    <Shell title="פירוט פער קליטה (1.1)" onClose={onClose}
      subtitle={`ילדים ברשות ${fmt(c.authority)} − מתוקצבים ${fmt(c.budgeted)} = ${fmt(c.gap)}. המיתר נותן רק סכומים לפי זרם וגיל, לכן הפער מוסבר בשלוש רמות.`}>
      <div className="flex flex-col gap-2">
        <H3>1. לפי סוג חינוך, גיל וזרם — איתור מול אמח&quot;י מול מיתר</H3>
        {!d.stream_known && <p className="text-xs text-[#9a6700]">באמח&quot;י שנטען לא מופה &quot;פיקוח&quot;, ולכן אין חלוקה לזרמים. לחלוקה — טען מחדש את אמח&quot;י ומפה את העמודה &quot;תאור פיקוח&quot;.</p>}
        <div className="overflow-x-auto">
          <table className="text-sm border-collapse">
            <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
              <th className={th}>סוג חינוך</th><th className={th}>גיל</th>{d.stream_known && <th className={th}>זרם</th>}
              <th className={th}>איתור</th><th className={th}>אמח&quot;י (משובצים)</th><th className={th}>מיתר (מתוקצבים)</th>
              <th className={th}>איתור − מיתר</th><th className={th}>תת-נושאים במיתר</th>
            </tr></thead>
            <tbody>
              {streams.map(r => {
                const gap = r.age === 'מתחת ל-3' ? r.itur : r.itur - (r.mitar ?? 0)
                return (
                  <tr key={`${r.sug}|${r.age}|${r.stream}`}>
                    <td className={td}>{r.sug}</td><td className={td}>{r.age}</td>{d.stream_known && <td className={td}>{r.stream || '—'}</td>}
                    <td className={td}>{fmt(r.itur)}</td><td className={td}>{fmt(r.amhi)}</td><td className={td}>{fmt(r.mitar)}</td>
                    <td className={`${td} ${diffCls(gap)}`}>{fmt(gap)}</td>
                    <td className={`${td} text-xs text-[#636c76]`}>
                      {r.mitar_labels.join(' · ') || (r.age === 'מתחת ל-3' ? 'לא מתוקצבים' : r.itur > 0 ? 'אין שורה נפרדת במיתר — ייתכן שנכללים בזרם אחר' : '')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="text-xs font-semibold"><tr>
              <td className="px-2 pt-2" colSpan={d.stream_known ? 3 : 2}>סה&quot;כ</td>
              <td className="px-2 pt-2">{fmt(tot(r => r.itur))}</td><td className="px-2 pt-2">{fmt(tot(r => r.amhi))}</td><td className="px-2 pt-2">{fmt(tot(r => r.mitar))}</td>
              <td className={`px-2 pt-2 ${diffCls(c.gap)}`}>{fmt(tot(r => r.itur) - tot(r => r.mitar))}</td><td />
            </tr></tfoot>
          </table>
        </div>
        {!!c.completion && <p className="text-xs text-[#636c76]">לא כולל {fmt(c.completion)} ילדי השלמה ב-GY003 (תוספת תקציבית — ראה 1.5).</p>}
      </div>

      <div className="flex flex-col gap-2">
        <H3>2. גנים שבהם מספר הילדים באיתור שונה מהמשובצים באמח&quot;י ({d.kindergartens.length})</H3>
        <p className="text-xs text-[#636c76]">אמח&quot;י נותן רק מספר לגן ולא רשימת ילדים, לכן אי אפשר לומר בוודאות אילו ילדים לא נקלטו — רק באיזה גן ובכמה.</p>
        {d.kindergartens.length === 0 ? <p className="text-sm text-[#1a7f37]">✅ בכל הגנים האיתור תואם לאמח&quot;י</p> : (
          <div className="overflow-x-auto">
            <table className="text-sm border-collapse">
              <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
                <th className={th}>סמל</th><th className={th}>גן</th><th className={th}>סוג חינוך</th>{d.stream_known && <th className={th}>פיקוח</th>}
                <th className={th}>איתור 3-4</th><th className={th}>אמח&quot;י 3-4</th><th className={th}>איתור 5-6</th><th className={th}>אמח&quot;י 5-6</th><th className={th}>הפרש (איתור − אמח&quot;י)</th>
              </tr></thead>
              <tbody>
                {d.kindergartens.map(k => (
                  <tr key={k.mosad_code}>
                    <td className={`${td} font-mono`}>{k.mosad_code}</td><td className={td}>{k.mosad_name}</td><td className={td}>{k.sug_hinuch}</td>{d.stream_known && <td className={td}>{k.pikuach}</td>}
                    <td className={`${td} ${k.itur_34 !== k.amhi_34 ? 'text-[#cf222e]' : ''}`}>{k.itur_34}</td><td className={td}>{fmt(k.amhi_34)}</td>
                    <td className={`${td} ${k.itur_56 !== k.amhi_56 ? 'text-[#cf222e]' : ''}`}>{k.itur_56}</td><td className={td}>{fmt(k.amhi_56)}</td>
                    <td className={`${td} ${diffCls(k.diff)}`}>{k.diff > 0 ? `+${k.diff}` : k.diff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <H3>3. ילדים עם סיבה שמסבירה פער ({d.students.length})</H3>
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <button onClick={() => setReason('')} className={`px-2 py-1 rounded-full border ${reason === '' ? 'bg-[#0969da] text-white border-[#0969da]' : 'border-[#d1d9e0] text-[#636c76]'}`}>הכל ({d.students.length})</button>
          {reasons.map(([r, x]) => (
            <button key={r} onClick={() => setReason(r)}
              className={`px-2 py-1 rounded-full border ${reason === r ? 'bg-[#0969da] text-white border-[#0969da]' : x.not_budgeted ? 'border-[#cf222e] text-[#cf222e]' : 'border-[#d1d9e0] text-[#636c76]'}`}>
              {r} ({x.count}){x.not_budgeted ? ' · לא מתוקצב' : ''}
            </button>
          ))}
        </div>
        {d.students.length === 0 ? <p className="text-sm text-[#1a7f37]">✅ אין ילדים עם סיבה לפער</p> : (
          <div className="ag-theme-alpine" style={{ height: Math.min(460, 60 + rows.length * 42) }}>
            <AgGridReact<ChildIssue> theme="legacy" rowData={rows} columnDefs={cols} enableRtl defaultColDef={defaultColDefWithFilter} />
          </div>
        )}
      </div>
    </Shell>
  )
}

// ─── 1.2 חיוב גננות ─────────────────────────────────────────────────────────────

export function TeachersGapPanel({ report, onClose }: { report: KgReport; onClose: () => void }) {
  const d = report.gap_details.teachers
  const t = report.summary.teachers
  return (
    <Shell title="פירוט פער חיוב גננות (1.2)" onClose={onClose}
      subtitle={`נדרש ${fmt(t.required)} (גננת לכל גן) − בפועל ${fmt(t.actual)} (משרות ב-GY033) = ${fmt(t.gap)}`}>
      {!d.stream_known && <p className="text-xs text-[#9a6700]">באמח&quot;י שנטען לא מופה &quot;פיקוח&quot;, ולכן ההשוואה היא לסך הכל בלבד. לחלוקה לפי זרם — טען מחדש את אמח&quot;י ומפה את העמודה &quot;תאור פיקוח&quot;.</p>}
      <div className="overflow-x-auto">
        <table className="text-sm border-collapse">
          <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
            <th className={th}>זרם</th><th className={th}>גנים (נדרש)</th><th className={th}>משרות ב-GY033 (בפועל)</th><th className={th}>פער</th><th className={th}>שורות ב-GY033</th>
          </tr></thead>
          <tbody>
            {d.streams.map(r => {
              const gap = r.required === null && r.actual === null ? null : (r.required ?? 0) - (r.actual ?? 0)
              return (
                <tr key={r.stream || 'all'}>
                  <td className={td}>{r.stream || (d.stream_known ? 'לא ידוע' : 'כל הגנים')}</td>
                  <td className={td}>{fmt(r.required)}</td><td className={td}>{fmt(r.actual)}</td>
                  <td className={`${td} ${diffCls(gap)}`}>{fmt(gap)}</td>
                  <td className={`${td} text-xs text-[#636c76]`}>{r.labels.join(' · ')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-[#0969da]">הגנים שנספרו כ&quot;נדרש&quot; ({d.kindergartens.length})</summary>
        <table className="text-sm border-collapse mt-2">
          <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
            <th className={th}>סמל</th><th className={th}>גן</th><th className={th}>סוג חינוך</th>{d.stream_known && <th className={th}>פיקוח</th>}
          </tr></thead>
          <tbody>
            {d.kindergartens.map(k => (
              <tr key={k.mosad_code}>
                <td className={`${td} font-mono`}>{k.mosad_code}</td><td className={td}>{k.mosad_name}</td><td className={td}>{k.sug_hinuch}</td>{d.stream_known && <td className={td}>{k.pikuach}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Shell>
  )
}

// ─── 1.3 סייעת שנייה ────────────────────────────────────────────────────────────

const AIDE_CLS: Record<string, string> = {
  'זכאי ולא מקבל': 'text-[#cf222e] font-semibold',
  'מקבל ולא זכאי לפי אמח"י': 'text-[#9a6700] font-semibold',
  'זכאי ומקבל': 'text-[#1a7f37]',
}

export function AideGapPanel({ report, onClose }: { report: KgReport; onClose: () => void }) {
  const rows = report.gap_details.aide
  const a = report.summary.aide
  const count = (st: string) => rows.filter(r => r.status === st).length
  return (
    <Shell title="פירוט פער סייעת שנייה (1.3)" onClose={onClose}
      subtitle={`זכאי = ${report.settings.aide_threshold} ומעלה משובצים 3-4 באמח"י · מקבל = יחידות בנושא ${report.settings.aide_topic} בקובץ המוכרים, לכל סמל`}>
      <p className="text-sm">
        <span className="text-[#cf222e] font-semibold">{count('זכאי ולא מקבל')} זכאים שלא מקבלים</span>
        {' · '}<span className="text-[#9a6700] font-semibold">{count('מקבל ולא זכאי לפי אמח"י')} מקבלים שאינם זכאים לפי אמח&quot;י</span>
        {' · '}<span className="text-[#1a7f37]">{count('זכאי ומקבל')} זכאים ומקבלים</span>
        {' · '}פער {fmt(a.gap)}
      </p>
      {rows.length === 0 ? <p className="text-sm text-[#636c76]">אין גנים זכאים או מקבלים בחודש הזה.</p> : (
        <div className="overflow-x-auto">
          <table className="text-sm border-collapse">
            <thead className="bg-[#f6f8fa] text-[#636c76] text-xs"><tr>
              <th className={th}>סמל</th><th className={th}>גן</th><th className={th}>משובצים 3-4 באמח&quot;י</th><th className={th}>טרום במצבת</th><th className={th}>יחידות במוכרים</th><th className={th}>מצב</th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.mosad_code}>
                  <td className={`${td} font-mono`}>{r.mosad_code}</td><td className={td}>{r.mosad_name || '—'}</td>
                  <td className={td}>{fmt(r.amhi_34)}</td><td className={td}>{fmt(r.mazevet_trom)}</td><td className={td}>{fmt(r.units)}</td>
                  <td className={`${td} ${AIDE_CLS[r.status]}`}>{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  )
}
