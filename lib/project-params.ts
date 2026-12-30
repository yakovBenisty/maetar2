import { getDb } from './mongo';
import type { ReservationsMode, SettlementParams } from './settlement';

export interface ProjectParamsDoc {
  project_id: string;
  overhead_pct: number;
  advance_pct: number;
  // התפלגות תקציב בהפעלה משותפת (אופציונלי) — ראו lib/settlement.ts
  rashut_split_type?: 'percentage' | 'fixed';
  rashut_split_value?: number;
  rashut_overhead_pct?: number;
  reservations_mode?: ReservationsMode;
  reservations_deduct_pct?: number;
  effective_from: Date;
  created_at: Date;
  created_by: string;
}

/** הפרמטרים הפעילים לפרויקט בתאריך נתון (ברירת מחדל: עכשיו) — העדכון האחרון שתחולתו כבר הגיעה. */
export async function getActiveParams(
  projectId: string,
  asOf: Date = new Date()
): Promise<SettlementParams> {
  const db = await getDb();
  const doc = await db
    .collection('PROJECT_PARAMS')
    .find({ project_id: projectId, effective_from: { $lte: asOf } })
    .sort({ effective_from: -1, created_at: -1 })
    .limit(1)
    .next();

  return {
    overheadPct: doc ? Number(doc.overhead_pct) : 0,
    advancePct: doc ? Number(doc.advance_pct) : 0,
    rashutSplitType: doc?.rashut_split_type ?? undefined,
    rashutSplitValue: doc?.rashut_split_value != null ? Number(doc.rashut_split_value) : undefined,
    rashutOverheadPct: doc?.rashut_overhead_pct ?? 0,
    reservationsMode: doc?.reservations_mode ?? undefined,
    reservationsDeductPct: doc?.reservations_deduct_pct ?? undefined,
  };
}

export interface ParamsBody {
  overhead_pct: number;
  advance_pct: number;
  effective_from: string;
  rashut_split_type?: 'percentage' | 'fixed';
  rashut_split_value?: number;
  rashut_overhead_pct?: number;
  reservations_mode?: ReservationsMode;
  reservations_deduct_pct?: number;
}

/** בדיקת תקינות משותפת להוספה ולעריכה של פרמטרים. מחזיר הודעת שגיאה, או null אם תקין. */
export function validateParamsBody(b: ParamsBody): string | null {
  if (b.overhead_pct == null || b.advance_pct == null || !b.effective_from) return 'שדות חובה חסרים';
  if (Number.isNaN(new Date(b.effective_from).getTime())) return 'תאריך תחולה לא תקין';
  for (const v of [b.overhead_pct, b.advance_pct, b.rashut_overhead_pct ?? 0, b.reservations_deduct_pct ?? 1]) {
    if (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 1) return 'אחוז חייב להיות בין 0 ל-100';
  }
  if (b.rashut_split_type && !['percentage', 'fixed'].includes(b.rashut_split_type)) return 'סוג התפלגות לא תקין';
  if (b.reservations_mode && !['expense', 'deduct'].includes(b.reservations_mode)) return 'אופן טיפול בשיריונים לא תקין';
  return null;
}

/** השדות שנוספו לפרמטרים — נשמרים רק כשנשלחו, כדי שרשומות ישנות יישארו כפי שהן. */
export function extraParamFields(b: ParamsBody): Record<string, unknown> {
  return {
    ...(b.rashut_overhead_pct != null ? { rashut_overhead_pct: Number(b.rashut_overhead_pct) } : {}),
    ...(b.reservations_mode ? { reservations_mode: b.reservations_mode } : {}),
    ...(b.reservations_deduct_pct != null ? { reservations_deduct_pct: Number(b.reservations_deduct_pct) } : {}),
  };
}
