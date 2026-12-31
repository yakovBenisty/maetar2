'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { links, operatorBalances, ymLabel, type InvoiceMonth, type OperatorBalance } from '@/lib/dashboard';

interface CollectionCount {
  name: string;
  count: number;
}

interface LastRun {
  runId: string;
  calcMonth: number | null;
  commands: number;
  total: number;
  errors: number;
  startedAt: string | null;
}

interface DashboardStats {
  connected: boolean;
  commandsCount: number;
  runsCount: number;
  errorRunsCount: number;
  collections: CollectionCount[];
  invoiceMonths?: InvoiceMonth[] | { error: true };
  lastRun?: LastRun | null | { error: true };
  error?: string;
}

const hebrewCollectionNames: Record<string, string> = {
  CHESHBONIT: 'חשבוניות',
  MUCARIM: 'מוצרים',
  SHARATIM: 'שירותים',
  YADANIIM: 'ידניים',
  GY: "גן ילדים",
  HASAOT: 'הסעות',
  HASNET: 'השנת',
  HASMASLULIM: 'המסלולים',
  MISROT: 'משרות',
  MISROTGY: "משרות ג'י",
  MOADON: 'מועדון',
  MUTAVIM: 'מוטבים',
  SHEFI: 'שפי',
  noseme: 'נושאים',
  mosdot: 'מוסדות',
  runs: 'ריצות',
  COMMANDS: 'פקודות',
  run_logs: 'לוגים',
  run_results: 'תוצאות',
  run_hashvha: 'השוואות',
};

const CARD = 'block bg-white border border-[#d1d9e0] rounded-xl transition-colors hover:border-[#0969da] hover:bg-[#f6f8fa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0969da]';

/** שקלים שלמים. עיגול שמגיע לאפס מוצג כ-0 ולא כ-"-0". */
const money = (n: number) => `${(Math.round(n) || 0).toLocaleString('he-IL')} ₪`;

const failed = (v: unknown): v is { error: true } => !!v && typeof v === 'object' && 'error' in v;

function StatCard({ label, value, color, icon, href, action }: {
  label: string;
  value: string | number;
  color: string;
  icon: string;
  href: string;
  action: string;
}) {
  return (
    <Link href={href} className={`${CARD} p-4`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xl" aria-hidden>{icon}</span>
        <span className={`text-xl font-bold ${color}`}>{value}</span>
      </div>
      <p className="text-sm text-[#636c76]">{label}</p>
      <p className="text-xs text-[#0969da] mt-1">{action} ←</p>
    </Link>
  );
}

/** כרטיס ראשי: כותרת, מספר גדול, שורת הסבר ולאן הלחיצה מובילה. בלי href הכרטיס מציג רק מצב. */
function MainCard({ title, value, note, href, action }: {
  title: string;
  value: string;
  note: React.ReactNode;
  href?: string;
  action?: string;
}) {
  const body = (
    <>
      <p className="text-sm text-[#636c76]">{title}</p>
      <p className="text-2xl font-bold text-[#1f2328] mt-2"><bdi>{value}</bdi></p>
      <div className="text-sm text-[#636c76] mt-1">{note}</div>
      {action && <p className="text-xs text-[#0969da] mt-3">{action} ←</p>}
    </>
  );
  return href
    ? <Link href={href} className={`${CARD} p-5`}>{body}</Link>
    : <div className="bg-white border border-[#d1d9e0] rounded-xl p-5">{body}</div>;
}

const FAILED_NOTE = 'הנתון לא נטען. רענן את המסך.';

/** עמודה לכל חודש, מהישן (ימין) לחדש (שמאל). לחיצה על חודש פותחת את החשבוניות שלו. */
function InvoiceChart({ months }: { months: InvoiceMonth[] }) {
  const total = months.reduce((s, m) => s + m.total, 0);
  const top = Math.max(0, ...months.map((m) => m.total));
  const bottom = Math.min(0, ...months.map((m) => m.total));
  const span = top - bottom || 1;
  const last = months[months.length - 1];
  // במסך צר הגרף נגלל; מתחילים מהחודשים האחרונים (ב-RTL הגלילה לסוף שלילית)
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = -scroller.current.scrollWidth; }, []);
  return (
    <div className="bg-white border border-[#d1d9e0] rounded-xl p-5 mb-6">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
        <div>
          <h2 className="text-base font-semibold text-[#1f2328]">חשבוניות ב-12 החודשים האחרונים</h2>
          <p className="text-xs text-[#636c76] mt-1">לפי חודש חישוב. לחיצה על חודש פותחת את הפירוט שלו.</p>
        </div>
        <Link href={links.income(months[0].ym, last.ym)} className="text-left rounded-lg px-3 py-1 hover:bg-[#f6f8fa]">
          <span className="block text-xl font-bold text-[#1f2328]" dir="ltr">{money(total)}</span>
          <span className="block text-xs text-[#0969da]">סה&quot;כ לכל התקופה, לפירוט ←</span>
        </Link>
      </div>
      <div ref={scroller} className="overflow-x-auto">
        <div className="flex gap-1 min-w-[760px]">
          {months.map((m) => (
            <Link key={m.ym} href={links.income(m.ym)} title={`${ymLabel(m.ym)}: ${money(m.total)}`}
              aria-label={`חשבוניות ${ymLabel(m.ym)}: ${money(m.total)}`}
              className="flex-1 rounded-lg px-1 py-2 text-center hover:bg-[#ddf4ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0969da]">
              <span className="block relative h-32" aria-hidden>
                <span className="absolute inset-x-0 border-t border-[#d1d9e0]" style={{ top: `${(top / span) * 100}%` }} />
                <span
                  className={`absolute inset-x-0 mx-auto w-6 ${m.total < 0 ? 'rounded-b bg-[#cf222e]' : 'rounded-t bg-[#0969da]'}`}
                  style={{ top: `${((top - Math.max(m.total, 0)) / span) * 100}%`, height: `${(Math.abs(m.total) / span) * 100}%` }}
                />
              </span>
              <span className={`block text-xs mt-2 whitespace-nowrap ${m.total < 0 ? 'text-[#cf222e]' : 'text-[#1f2328]'}`} dir="ltr">
                {(Math.round(m.total) || 0).toLocaleString('he-IL')}
              </span>
              <span className="block text-xs text-[#636c76]">{ymLabel(m.ym)}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

/** יתרת כל הפרויקטים הפתוחים, כרטיס לכל מפעיל. נטען בנפרד כי החישוב עובר על כל הפרויקטים. */
function OperatorBalances() {
  const [balances, setBalances] = useState<OperatorBalance[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/settlement/dashboard')
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setBalances(operatorBalances(d.rows));
      })
      .catch(() => setError(FAILED_NOTE));
  }, []);

  return (
    <section className="mb-6">
      <h2 className="text-base font-semibold text-[#1f2328] mb-3">יתרה לתשלום לפי מפעיל</h2>
      {error ? (
        <p role="alert" className="text-sm text-[#cf222e]">{error}</p>
      ) : !balances ? (
        <p className="text-sm text-[#636c76]">מחשב יתרות...</p>
      ) : balances.length === 0 ? (
        <p className="text-sm text-[#636c76]">אין פרויקטים פתוחים</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {balances.map((b) => (
            <Link key={b.operator} href={links.operator(b.operator)} className={`${CARD} p-5`}>
              <p className="text-sm font-medium text-[#1f2328]">{b.operator || 'ללא מפעיל'}</p>
              <p className={`text-2xl font-bold mt-2 text-right ${Math.round(b.balance) < 0 ? 'text-[#cf222e]' : 'text-[#1f2328]'}`}>
                <bdi dir="ltr">{money(b.balance)}</bdi>
              </p>
              <p className="text-sm text-[#636c76] mt-1">
                {b.projects === 1 ? 'פרויקט פתוח אחד' : `${b.projects} פרויקטים פתוחים`}
                {b.negativeProjects > 0 && <span className="text-[#cf222e]"> · {b.negativeProjects} במינוס</span>}
              </p>
              {Math.round(b.pending) !== 0 && <p className="text-sm text-[#9a6700]">מתוכה ממתין לאישור תשלום או קיזוז: <bdi dir="ltr" className="whitespace-nowrap">{money(b.pending)}</bdi></p>}
              <p className="text-xs text-[#0969da] mt-3">לפירוט הפרויקטים ←</p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const role = session?.user?.role;
  const canManage = role === 'admin' || role === 'super_admin' || role === 'program_manager';
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/dashboard/stats')
      .then((r) => r.json())
      .then((data: DashboardStats) => {
        setStats(data);
        setLoading(false);
      })
      .catch(() => {
        setStats({
          connected: false,
          commandsCount: 0,
          runsCount: 0,
          errorRunsCount: 0,
          collections: [],
        });
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-64">
        <div className="text-[#636c76] text-lg">טוען נתונים...</div>
      </div>
    );
  }

  const monthsFailed = !stats?.connected || failed(stats.invoiceMonths);
  const months = stats && Array.isArray(stats.invoiceMonths) ? stats.invoiceMonths : [];
  const lastMonth = months[months.length - 1];
  const runFailed = !stats?.connected || failed(stats.lastRun);
  const lastRun = stats?.lastRun && !failed(stats.lastRun) ? stats.lastRun : null;

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-[#1f2328] mb-1">דשבורד</h1>
        <p className="text-[#636c76] text-sm">מערכת פקודות תשלום - עיריית נתיבות, מחלקת חינוך</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        {!lastMonth ? (
          <MainCard title="החודש האחרון שנקלטו בו כספים" value="אין נתון" note={monthsFailed ? FAILED_NOTE : 'לא נקלטו חשבוניות'}
            {...(monthsFailed ? {} : { href: '/upload', action: 'להעלאת קבצים' })} />
        ) : (
          <MainCard title="החודש האחרון שנקלטו בו כספים" value={ymLabel(lastMonth.ym)}
            note={<>סכום החשבוניות: <bdi dir="ltr">{money(lastMonth.total)}</bdi></>}
            href={links.income(lastMonth.ym)} action="לפירוט החודש" />
        )}
        {!lastRun ? (
          <MainCard title="הפקודה האחרונה שיצאה" value="אין נתון" note={runFailed ? FAILED_NOTE : 'עוד לא הופקה פקודה'}
            {...(runFailed ? {} : { href: '/prepare', action: 'להכנת פקודה' })} />
        ) : (
          <MainCard title="הפקודה האחרונה שיצאה" value={lastRun.calcMonth ? `חודש ${ymLabel(lastRun.calcMonth)}` : lastRun.runId}
            note={
              <>
                {lastRun.commands === 1 ? 'שורה אחת' : `${lastRun.commands.toLocaleString('he-IL')} שורות`} · סה&quot;כ <bdi dir="ltr">{money(lastRun.total)}</bdi>
                {lastRun.startedAt && ` · הופקה ב-${new Date(lastRun.startedAt).toLocaleDateString('he-IL')}`}
                {lastRun.errors > 0 && <span className="text-[#cf222e]"> · ⚠️ {lastRun.errors} שגיאות</span>}
              </>
            }
            href={links.run(lastRun.runId)} action="לפתיחת הפקודה" />
        )}
      </div>

      {months.length > 0 && <InvoiceChart months={months} />}

      {canManage && <OperatorBalances />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="חיבור MongoDB"
          value={stats?.connected ? 'מחובר' : 'מנותק'}
          color={stats?.connected ? 'text-[#1a7f37]' : 'text-[#cf222e]'}
          icon={stats?.connected ? '✅' : '❌'}
          href="#collections"
          action="לאוספי הנתונים"
        />
        <StatCard
          label="סה״כ פקודות"
          value={stats?.commandsCount ?? 0}
          color="text-[#0969da]"
          icon="📋"
          href="/runs"
          action="להיסטוריית הריצות"
        />
        <StatCard
          label="ריצות שבוצעו"
          value={stats?.runsCount ?? 0}
          color="text-[#1a7f37]"
          icon="▶️"
          href="/runs"
          action="להיסטוריית הריצות"
        />
        <StatCard
          label="ריצות עם שגיאות"
          value={stats?.errorRunsCount ?? 0}
          color="text-[#cf222e]"
          icon="⚠️"
          href="/runs?status=error"
          action="לריצות עם שגיאות"
        />
      </div>

      {/* Collections table */}
      <div id="collections" className="scroll-mt-20 bg-white border border-[#d1d9e0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#d1d9e0] bg-[#f6f8fa]">
          <h2 className="text-base font-semibold text-[#1f2328]">אוספי נתונים</h2>
          <p className="text-xs text-[#636c76] mt-1">מספר רשומות בכל קולקשן</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#d1d9e0]">
                <th className="text-right px-6 py-3 text-xs font-medium text-[#636c76] uppercase tracking-wider">
                  שם אוסף
                </th>
                <th className="text-right px-6 py-3 text-xs font-medium text-[#636c76] uppercase tracking-wider">
                  שם בעברית
                </th>
                <th className="text-right px-6 py-3 text-xs font-medium text-[#636c76] uppercase tracking-wider">
                  מספר רשומות
                </th>
              </tr>
            </thead>
            <tbody>
              {stats?.collections.map((col, idx) => (
                <tr
                  key={col.name}
                  className={`border-b border-[#d1d9e0] hover:bg-[#eaeef2] transition-colors ${
                    idx % 2 === 0 ? 'bg-white' : 'bg-[#f6f8fa]'
                  }`}
                >
                  <td className="px-6 py-3 text-sm font-mono text-[#0969da]">{col.name}</td>
                  <td className="px-6 py-3 text-sm text-[#1f2328]">
                    {hebrewCollectionNames[col.name] ?? col.name}
                  </td>
                  <td className="px-6 py-3">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        col.count > 0
                          ? 'bg-[#ddf4ff] text-[#0969da]'
                          : 'bg-[#f0f3f6] text-[#8c959f]'
                      }`}
                    >
                      {col.count.toLocaleString('he-IL')}
                    </span>
                  </td>
                </tr>
              ))}
              {(!stats?.collections || stats.collections.length === 0) && (
                <tr>
                  <td colSpan={3} className="px-6 py-8 text-center text-[#636c76] text-sm">
                    אין נתונים זמינים
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
