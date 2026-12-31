/**
 * הודעת חיוב (SETTLEMENT_RUNS): נוצרת כ-pending עם סכום מוצע, ויורדת מהיתרה רק כשמאשרים ששולמה.
 * כשהיתרה במינוס ההודעה יוצאת על מינוס: סכום שיש לקזז מהמפעיל. רק רישום הקיזוז (paid_total שלילי) מקטין
 * את "שולם" וסוגר את המינוס.
 * רשומות בלי status נוצרו לפני כן, כשהפקת דוח נרשמה מיד כתשלום, ונחשבות ששולמו.
 */
export type ChargeStatus = 'pending' | 'paid' | 'not_paid' | 'replaced';

export const chargeStatus = (run: { status?: ChargeStatus }): ChargeStatus => run.status ?? 'paid';

/** סכום ההודעה באגורות שלמות, שלילי כשיש לקזז מהמפעיל; null כשהיתרה מאוזנת. */
export function chargeAmount(balance: number): number | null {
  const amount = Math.round(balance * 100) / 100;
  return amount !== 0 ? amount : null;
}

/** הודעה לתשלום נסגרת בסכום חיובי, והודעה במינוס נסגרת בסכום שלילי. */
export function isValidPayment(suggested: number, amount: number): boolean {
  return Number.isFinite(amount) && (suggested < 0 ? amount < 0 : amount > 0);
}

export const TRANSITIONS: Record<'paid' | 'not_paid' | 'reopen', ChargeStatus[]> = {
  paid: ['pending'],
  not_paid: ['pending'],
  reopen: ['paid', 'not_paid'],
};
