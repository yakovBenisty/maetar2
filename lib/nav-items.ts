import { operatorMayOpen } from './operator-access.ts';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
  settlementOnly?: boolean;
  managerOnly?: boolean;
}

export interface NavGroup {
  group: string;
  icon: string;
  items: NavItem[];
}

export type NavEntry = NavItem | NavGroup;

/** התפריט לפי סדר העבודה: קליטה ← בקרה ← פקודות ← התחשבנות, ובסוף הגדרות. */
export const NAV: NavEntry[] = [
  { href: '/', label: 'דשבורד', icon: '📊' },
  {
    group: 'קליטת נתונים',
    icon: '📥',
    items: [
      { href: '/mitar-sync', label: 'סנכרון מית"ר', icon: '🔄' },
      { href: '/upload', label: 'העלאת קבצים', icon: '📁' },
    ],
  },
  {
    group: 'בקרה וניתוח',
    icon: '🔬',
    items: [
      { href: '/audit', label: 'דוח בקרה', icon: '🔍' },
      { href: '/kindergarten-control', label: 'בקרת גני ילדים', icon: '🧸' },
      { href: '/authority-files', label: 'קבצי רשות (גנים)', icon: '🗃️' },
      { href: '/reports/income', label: 'הכנסות משרד החינוך', icon: '💰' },
      { href: '/rikhuz', label: 'דוח ריכוז', icon: '📑' },
      { href: '/reports', label: 'דוח PIVOT', icon: '📈' },
    ],
  },
  {
    group: 'פקודות תשלום',
    icon: '💳',
    items: [
      { href: '/prepare', label: 'הכנת פקודה', icon: '⚙️' },
      { href: '/runs', label: 'היסטוריית ריצות', icon: '📋' },
    ],
  },
  {
    group: 'התחשבנות פרויקטים',
    icon: '🧮',
    items: [
      { href: '/projects', label: 'פרויקטים', icon: '📂', settlementOnly: true },
      { href: '/settlement/dashboard', label: 'לוח ריכוז פרויקטים', icon: '📊', settlementOnly: true, managerOnly: true },
      { href: '/settlement/notices', label: 'הודעות חיוב למפעיל', icon: '✉️', settlementOnly: true, managerOnly: true },
      { href: '/settlement/operator-report', label: 'דוח מפעיל מאוחד', icon: '🧾', settlementOnly: true },
    ],
  },
  {
    group: 'הגדרות',
    icon: '🛠️',
    items: [
      { href: '/noseme', label: 'נושאים', icon: '🏷️' },
      { href: '/mapping', label: 'מיפוי נושאים', icon: '🗂️' },
      { href: '/mosdot', label: 'מוסדות', icon: '🏫' },
      { href: '/operators', label: 'מפעילים', icon: '🤝', managerOnly: true },
      { href: '/users', label: 'משתמשים', icon: '👥', adminOnly: true },
    ],
  },
];

export function navFor(role: string | undefined): NavEntry[] {
  // לספק יש רק כמה מסכים, ולכן בלי קבוצות
  if (role === 'operator') return NAV.flatMap((e) => ('group' in e ? e.items : [e])).filter((i) => operatorMayOpen(i.href));

  const isAdmin = role === 'admin' || role === 'super_admin';
  const isManager = isAdmin || role === 'program_manager';
  const canSee = (i: NavItem) => (!i.adminOnly || isAdmin) && (!(i.settlementOnly || i.managerOnly) || isManager);
  return NAV
    .map((e) => ('group' in e ? { ...e, items: e.items.filter(canSee) } : e))
    .filter((e) => ('group' in e ? e.items.length > 0 : canSee(e)));
}

/** הפריט הפעיל, גם במסך פנימי כמו /projects/123. הכתובת הארוכה גוברת: /reports/income אינו /reports. */
export function activeHref(pathname: string): string | undefined {
  return NAV
    .flatMap((e) => ('group' in e ? e.items : [e]))
    .map((i) => i.href)
    .filter((href) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}
