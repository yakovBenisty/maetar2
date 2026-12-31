'use client';

import { operatorMayOpen } from '@/lib/operator-access';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession, signOut } from 'next-auth/react';

interface NavItem {
  href: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
  settlementOnly?: boolean;
  managerOnly?: boolean;
}

interface NavGroup {
  group: string;
  icon: string;
  items: NavItem[];
}

const navItems: (NavItem | NavGroup)[] = [
  { href: '/', label: 'דשבורד', icon: '📊' },
  { href: '/upload', label: 'העלאת קבצים', icon: '📁' },
  { href: '/mitar-sync', label: 'סנכרון מית"ר', icon: '🔄' },
  { href: '/prepare', label: 'הכנת פקודה', icon: '⚙️' },
  { href: '/runs', label: 'היסטוריית ריצות', icon: '📋' },
  { href: '/rikhuz', label: 'דוח ריכוז', icon: '📑' },
  { href: '/reports', label: 'דוח PIVOT', icon: '📈' },
  { href: '/reports/income', label: 'הכנסות משרד החינוך', icon: '💰' },
  { href: '/mapping', label: 'מיפוי נושאים', icon: '🗂️' },
  {
    group: 'ניתוח נתוני מיתר',
    icon: '🔬',
    items: [
      { href: '/audit', label: 'דוח בקרה', icon: '🔍' },
      { href: '/kindergarten-control', label: 'בקרת גני ילדים', icon: '🧸' },
      { href: '/authority-files', label: 'קבצי רשות (גנים)', icon: '🗃️' },
    ],
  },
  { href: '/noseme', label: 'נושאים', icon: '🏷️' },
  { href: '/mosdot', label: 'מוסדות', icon: '🏫' },
  { href: '/projects', label: 'פרויקטים (התחשבנות)', icon: '🧮', settlementOnly: true },
  { href: '/settlement/dashboard', label: 'לוח ריכוז מפעילים', icon: '📊', settlementOnly: true, managerOnly: true },
  { href: '/settlement/operator-report', label: 'דוח מפעיל מאוחד', icon: '🧾', settlementOnly: true },
  { href: '/users', label: 'משתמשים', icon: '👥', adminOnly: true },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

interface DbStatus {
  connected: boolean;
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [dbStatus, setDbStatus] = useState<DbStatus | null>(null);

  const isAdmin = session?.user?.role === 'admin' || session?.user?.role === 'super_admin';
  const settlementRole = session?.user?.role;
  const isSettlementManager = settlementRole === 'admin' || settlementRole === 'super_admin' || settlementRole === 'program_manager';
  const hasSettlementAccess = isSettlementManager || settlementRole === 'operator';
  const displayName =
    session?.user?.firstName
      ? `${session.user.firstName} ${session.user.lastName ?? ''}`.trim()
      : session?.user?.name ?? session?.user?.email ?? '';

  useEffect(() => {
    if (!settlementRole || settlementRole === 'operator') return; // הנתון חסום לספקים
    fetch('/api/dashboard/stats')
      .then((r) => r.json())
      .then((data) => setDbStatus({ connected: data.connected ?? false }))
      .catch(() => setDbStatus({ connected: false }));
  }, [settlementRole]);

  const isOperator = settlementRole === 'operator';

  const canSee = (item: NavItem) => {
    if (isOperator) return operatorMayOpen(item.href);
    if (item.adminOnly && !isAdmin) return false;
    if (item.settlementOnly && !hasSettlementAccess) return false;
    if (item.managerOnly && !isSettlementManager) return false;
    return true;
  };
  const visibleItems = navItems
    .map((e) => ('group' in e ? { ...e, items: e.items.filter(canSee) } : e))
    .filter((e) => ('group' in e ? e.items.length > 0 : canSee(e)));

  // קבוצה פתוחה כשאחד הדפים שלה פעיל; אפשר לפתוח ולסגור ידנית
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const isGroupOpen = (g: NavGroup) =>
    openGroups[g.group] ?? g.items.some((i) => pathname === i.href);

  const renderLink = (item: NavItem, nested = false) => {
    const isActive = pathname === item.href;
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          onClick={onClose}
          className={`
            flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors
            ${nested ? 'mr-4' : ''}
            ${
              isActive
                ? 'bg-[#ddf4ff] text-[#0969da] border border-[#0969da]'
                : 'text-[#636c76] hover:bg-[#f0f3f6] hover:text-[#1f2328]'
            }
          `}
        >
          <span className="text-base">{item.icon}</span>
          <span>{item.label}</span>
        </Link>
      </li>
    );
  };

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-30 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`print:hidden 
          fixed top-0 right-0 h-full w-56 bg-white border-l border-[#d1d9e0] z-40
          flex flex-col
          transition-transform duration-300 ease-in-out
          ${isOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'}
        `}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[#d1d9e0]">
          <div>
            <h1 className="text-sm font-bold text-[#0969da]">מערכת פקודות</h1>
            <p className="text-xs text-[#636c76]">עיריית נתיבות</p>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden text-[#636c76] hover:text-[#1f2328] p-1 rounded"
          >
            ✕
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4">
          <ul className="space-y-1 px-2">
            {visibleItems.map((entry) => {
              if (!('group' in entry)) return renderLink(entry);
              const open = isGroupOpen(entry);
              return (
                <li key={entry.group}>
                  <button
                    type="button"
                    onClick={() => setOpenGroups((o) => ({ ...o, [entry.group]: !open }))}
                    aria-expanded={open}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#1f2328] font-medium hover:bg-[#f0f3f6] transition-colors"
                  >
                    <span className="text-base">{entry.icon}</span>
                    <span className="flex-1 text-right">{entry.group}</span>
                    <span className="text-xs text-[#636c76]">{open ? '▾' : '◂'}</span>
                  </button>
                  {open && <ul className="space-y-1 mt-1">{entry.items.map((i) => renderLink(i, true))}</ul>}
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Footer: user info + DB status + logout */}
        <div className="p-4 border-t border-[#d1d9e0] space-y-3">
          {/* DB Status */}
          {!isOperator && <div className="flex items-center gap-2 text-xs">
            <span
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                dbStatus === null
                  ? 'bg-[#9a6700]'
                  : dbStatus.connected
                  ? 'bg-[#1a7f37]'
                  : 'bg-[#cf222e]'
              }`}
            />
            <span className="text-[#636c76]">
              {dbStatus === null
                ? 'מתחבר...'
                : dbStatus.connected
                ? 'MongoDB מחובר'
                : 'MongoDB מנותק'}
            </span>
          </div>}

          {/* User info */}
          {session?.user && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#1f2328] truncate">{displayName}</p>
                <p className="text-xs text-[#8c959f] truncate">
                  {isAdmin ? 'מנהל מערכת' : 'משתמש'}
                </p>
              </div>
              <button
                onClick={() => signOut({ callbackUrl: '/login' })}
                title="התנתק"
                className="flex-shrink-0 text-xs text-[#636c76] hover:text-[#cf222e] p-1 rounded hover:bg-[#f0f3f6] transition-colors"
              >
                ↩
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
