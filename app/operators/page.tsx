'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';

interface Operator {
  _id?: string; // חסר למפעיל שמופיע רק בפרויקטים
  name: string;
  tax_id?: string;
  contact_name?: string;
  phone?: string;
  emails: string[];
  projects: number;
  unregistered: string[];
}
interface Form { _id?: string; previous_name?: string; name: string; tax_id: string; contact_name: string; phone: string; emails: string }
interface Impact { projects: number; gained: string[]; lost: string[] }

const EMPTY: Form = { name: '', tax_id: '', contact_name: '', phone: '', emails: '' };
const FIELDS: { key: 'name' | 'tax_id' | 'contact_name' | 'phone'; label: string; ltr?: boolean }[] = [
  { key: 'name', label: 'שם המפעיל *' },
  { key: 'tax_id', label: 'ח.פ', ltr: true },
  { key: 'contact_name', label: 'איש קשר' },
  { key: 'phone', label: 'טלפון', ltr: true },
];
const input = 'w-full border border-[#d1d9e0] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#0969da]';
const th = 'px-4 py-3 text-xs font-medium text-[#636c76]';

export default function OperatorsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const canManage = role === 'admin' || role === 'super_admin' || role === 'program_manager';

  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (status !== 'loading' && !canManage) router.replace('/');
  }, [status, canManage, router]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/operators');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'שגיאה בטעינה');
      setOperators([...data.operators, ...data.unlisted].sort((a: Operator, b: Operator) => a.name.localeCompare(b.name, 'he')));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (canManage) load(); }, [canManage, load]);

  function openForm(o?: Operator) {
    setError(''); setSuccess('');
    setForm(o
      ? { _id: o._id, previous_name: o._id ? undefined : o.name, name: o.name, tax_id: o.tax_id ?? '', contact_name: o.contact_name ?? '', phone: o.phone ?? '', emails: o.emails.join('\n') }
      : EMPTY);
  }

  async function send(body: Record<string, unknown>) {
    const res = await fetch('/api/operators', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error ?? 'שגיאה בשמירה');
    return data as Impact;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true); setError(''); setSuccess('');
    try {
      const body = { ...form, emails: form.emails.split(/[\n,;]+/) };
      const impact = await send({ ...body, dry_run: true });
      const changes = [
        impact.gained.length > 0 && `יקבלו גישה: ${impact.gained.join(', ')}`,
        impact.lost.length > 0 && `יאבדו גישה: ${impact.lost.join(', ')}`,
      ].filter(Boolean);
      if (impact.projects > 0 && !confirm([`השינוי יחול על ${impact.projects} פרויקטים.`, ...changes, 'לשמור?'].join('\n'))) return;
      await send(body);
      setForm(null);
      setSuccess(`פרטי המפעיל נשמרו${impact.projects ? ` ועודכנו ב-${impact.projects} פרויקטים` : ''}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(o: Operator) {
    if (!confirm(`למחוק את "${o.name}"?`)) return;
    setError(''); setSuccess('');
    const res = await fetch(`/api/operators?id=${o._id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? 'שגיאה במחיקה');
    await load();
  }

  if (status === 'loading' || !canManage) return <div className="p-8 text-[#636c76] text-sm">טוען...</div>;

  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1f2328]">מפעילים</h1>
          <p className="text-sm text-[#636c76] mt-0.5">פרטי המפעילים. המיילים קובעים מי רואה את הפרויקטים של המפעיל.</p>
        </div>
        <button onClick={() => openForm()} className="px-4 py-2 bg-[#0969da] text-white text-sm font-medium rounded-lg hover:bg-[#0860ca]">+ הוסף מפעיל</button>
      </div>

      {error && <div role="alert" className="mb-4 p-3 bg-[#fff0f0] border border-[#ffb3b3] rounded-lg text-sm text-[#cf222e]">{error}</div>}
      {success && <div role="status" className="mb-4 p-3 bg-[#f0fff4] border border-[#96d6a0] rounded-lg text-sm text-[#1a7f37]">{success}</div>}

      {form && (
        <form onSubmit={handleSave} className="mb-6 bg-white border border-[#d1d9e0] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <h2 className="sm:col-span-2 text-base font-semibold text-[#1f2328]">{form._id || form.previous_name ? 'עריכת מפעיל' : 'מפעיל חדש'}</h2>
          {FIELDS.map((f) => (
            <label key={f.key} className="text-xs font-medium text-[#636c76]">
              {f.label}
              <input required={f.key === 'name'} dir={f.ltr ? 'ltr' : undefined} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={`${input} mt-1 font-normal text-[#1f2328]`} />
            </label>
          ))}
          <label className="sm:col-span-2 text-xs font-medium text-[#636c76]">
            מיילים, אחד בכל שורה
            <textarea dir="ltr" rows={3} value={form.emails} onChange={(e) => setForm({ ...form, emails: e.target.value })} className={`${input} mt-1 font-normal text-[#1f2328]`} />
            <span className="font-normal text-[#8c959f]">כדי להיכנס למערכת, כל מייל צריך להופיע גם במסך &quot;משתמשים&quot; בסוג מפעיל.</span>
          </label>
          <div className="sm:col-span-2 flex gap-2 justify-end">
            <button type="button" onClick={() => setForm(null)} className="px-4 py-2 text-sm text-[#636c76] border border-[#d1d9e0] rounded-lg hover:bg-[#f0f3f6]">ביטול</button>
            <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium bg-[#0969da] text-white rounded-lg hover:bg-[#0860ca] disabled:opacity-60">{saving ? 'שומר...' : 'שמור'}</button>
          </div>
        </form>
      )}

      <div className="bg-white border border-[#d1d9e0] rounded-xl overflow-x-auto">
        {loading ? <div className="p-8 text-center text-sm text-[#636c76]">טוען...</div>
          : operators.length === 0 ? <div className="p-8 text-center text-sm text-[#636c76]">אין מפעילים עדיין</div> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#f6f8fa] border-b border-[#d1d9e0] text-right">
                  <th className={th}>שם</th><th className={th}>ח.פ</th><th className={th}>איש קשר</th><th className={th}>טלפון</th><th className={th}>מיילים</th><th className={th}>פרויקטים</th><th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {operators.map((o) => (
                  <tr key={o.name} className="border-b border-[#f0f3f6] align-top">
                    <td className="px-4 py-3 font-medium text-[#1f2328]">{o.name}</td>
                    <td className="px-4 py-3 text-[#636c76]">{o.tax_id}</td>
                    <td className="px-4 py-3 text-[#636c76]">{o.contact_name}</td>
                    <td className="px-4 py-3 text-[#636c76]"><span dir="ltr">{o.phone}</span></td>
                    <td className="px-4 py-3 text-[#636c76]">
                      {o.emails.map((e) => (
                        <div key={e}><span dir="ltr">{e}</span>{o.unregistered.includes(e) && <span className="mr-2 text-xs text-[#9a6700]">לא מוגדר במשתמשים</span>}</div>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-[#636c76]">{o.projects}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button onClick={() => openForm(o)} className="text-xs text-[#0969da] hover:underline">ערוך</button>
                      {o._id && o.projects === 0 && <button onClick={() => handleDelete(o)} className="mr-2 text-xs text-[#cf222e] hover:underline">מחק</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}
