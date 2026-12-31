/**
 * הודעת חיוב (SETTLEMENT_RUNS): נוצרת כ-pending עם סכום מוצע, ויורדת מהיתרה רק כשמאשרים ששולמה.
 * רשומות בלי status נוצרו לפני כן, כשהפקת דוח נרשמה מיד כתשלום, ונחשבות ששולמו.
 */
export type ChargeStatus = 'pending' | 'paid' | 'not_paid' | 'replaced';

export const chargeStatus = (run: { status?: ChargeStatus }): ChargeStatus => run.status ?? 'paid';

/** סכום לתשלום באגורות שלמות; null כשאין מה לשלם. */
export function chargeAmount(balance: number): number | null {
  const amount = Math.round(balance * 100) / 100;
  return amount > 0 ? amount : null;
}

export const TRANSITIONS: Record<'paid' | 'not_paid' | 'reopen', ChargeStatus[]> = {
  paid: ['pending'],
  not_paid: ['pending'],
  reopen: ['paid', 'not_paid'],
};
