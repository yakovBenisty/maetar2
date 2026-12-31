import { chargeStatus, type ChargeStatus } from './charges.ts';
import type { SettlementBreakdown } from './settlement.ts';

/**
 * הודעת חיוב מרוכזת למפעיל: שורה לכל פרויקט, בפלוס או במינוס, וסה"כ. כל שורה היא רשומת SETTLEMENT_RUNS
 * רגילה של הפרויקט, עם notice_id משותף, ולכן הרישום והיתרה נשארים לפי פרויקט.
 */
export interface NoticeRun {
  _id: string;
  notice_id: string;
  operator_name: string;
  project_id: string;
  breakdown: SettlementBreakdown;
  suggested_amount: number;
  paid_total: number;
  status?: ChargeStatus;
  paid_date?: string | Date | null;
  created_at: string | Date;
  created_by: string;
}

export interface NoticeLine {
  project_id: string;
  name: string;
  budget_year: string;
  tabar_section: string;
  /** מצב הפרויקט ביום הוצאת ההודעה */
  breakdown: SettlementBreakdown;
  amount: number;
  paid: number;
  paid_date: string | Date | null;
  status: ChargeStatus;
}

export interface Notice {
  _id: string;
  operator_name: string;
  created_at: string | Date;
  created_by: string;
  /** partial: שולם חלק מהשורות או חלק מהסכום. mixed: שורות במצבים שונים בלי שנרשם תשלום */
  status: ChargeStatus | 'partial' | 'mixed';
  lines: NoticeLine[];
  total: number;
  paid_total: number;
}

const cents = (n: number) => Math.round(n * 100) / 100 || 0;

function noticeStatus(lines: NoticeLine[]): Notice['status'] {
  const statuses = new Set(lines.map((l) => l.status));
  if (statuses.has('paid')) return lines.every((l) => l.status === 'paid' && cents(l.paid) === cents(l.amount)) ? 'paid' : 'partial';
  return statuses.size === 1 ? lines[0].status : 'mixed';
}

export function buildNotices(
  runs: NoticeRun[],
  projects: Map<string, { name: string; budget_year: string; tabar_section: string }>,
): Notice[] {
  const groups = new Map<string, NoticeRun[]>();
  for (const r of runs) groups.set(r.notice_id, [...(groups.get(r.notice_id) ?? []), r]);
  return [...groups].map(([id, group]) => {
    const lines = group.map((r) => {
      const p = projects.get(r.project_id);
      return {
        project_id: r.project_id,
        name: p?.name ?? '',
        budget_year: p?.budget_year ?? '',
        tabar_section: p?.tabar_section ?? '',
        breakdown: r.breakdown,
        amount: r.suggested_amount,
        paid: r.paid_total,
        paid_date: r.paid_date ?? null,
        status: chargeStatus(r),
      };
    });
    return {
      _id: id,
      operator_name: group[0].operator_name,
      created_at: group[0].created_at,
      created_by: group[0].created_by,
      status: noticeStatus(lines),
      lines,
      total: cents(lines.reduce((sum, l) => sum + l.amount, 0)),
      paid_total: cents(lines.reduce((sum, l) => sum + l.paid, 0)),
    };
  }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}
