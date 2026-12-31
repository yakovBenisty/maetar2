import type { Notice } from './notices.ts';
import { buildBoard } from './summary-board.ts';

/** שקלים שלמים, כמו בגיליון. */
const whole = (n: number) => (Math.round(n) || 0).toLocaleString('en-US');
/** סכומים לתשלום ולרישום: האגורות מוצגות רק כשיש, כדי שהרישום יהיה מדויק. */
function payable(n: number): string {
  const agorot = Math.round(n * 100) || 0;
  return (agorot / 100).toLocaleString('en-US', agorot % 100 ? { minimumFractionDigits: 2 } : {});
}

/** תוכן המסמך המודפס: אותן שורות, אותו סדר ואותו נוסח של לשונית "עדכני", לפי המצב ביום הוצאת ההודעה. */
export function noticeDocument(n: Notice) {
  const rows = buildBoard(n.lines.map((l) => ({
    project: { _id: l.project_id, name: l.name, operator_name: n.operator_name, tabar_section: l.tabar_section },
    breakdown: l.breakdown,
    pendingCharge: null,
  })))
    .filter((r) => r.kind !== 'info')
    .map((r) => {
      const balance = r.kind === 'balance';
      const values = balance ? [...n.lines.map((l) => l.amount), n.total].map(payable) : [...r.values, r.total].map(whole);
      return { label: r.label.replace(/^[+-] /, '').replace('למפעיל', `ל${n.operator_name}`), balance, values };
    });
  return {
    date: new Date(n.created_at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }),
    intro: `להלן מצב הפרויקטים המוצגים בקבצי המית"ר ומופעלים ע"י ${n.operator_name}`,
    projects: n.lines.map((l) => l.name),
    rows,
    transfer: payable(n.total),
    request: `אבקש לבצע רישום הוצאות בהתאם לחלוקה לפרויקטים המופיעים לעיל${n.total > 0 ? ` ולהכין תשלום ל${n.operator_name}` : ''}`,
    bookkeeping: [
      { label: 'סעיף', values: n.lines.map((l) => l.tabar_section) },
      { label: 'סכום', values: n.lines.map((l) => payable(l.amount)) },
    ],
  };
}
