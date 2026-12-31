// כללי עריכת מפעיל. השם והמיילים מועתקים לכל פרויקט של המפעיל, והמיילים קובעים אילו פרויקטים הוא רואה.

export interface OperatorFields {
  name: string;
  tax_id: string;
  contact_name: string;
  phone: string;
  emails: string[];
}

const text = (v: unknown, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * מייל שרשום במסך המשתמשים נשמר באיות שלו שם: בדיקת הגישה משווה תו בתו למייל שאיתו נכנסים.
 */
export function parseOperator(body: Record<string, unknown>, userEmails: string[] = []): OperatorFields | { error: string } {
  const name = text(body.name);
  if (!name) return { error: 'חסר שם מפעיל' };
  const registered = new Map(userEmails.map((e) => [e.toLowerCase(), e]));
  const emails = new Map<string, string>();
  for (const raw of Array.isArray(body.emails) ? body.emails : []) {
    const email = text(raw);
    if (!email) continue;
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return { error: `כתובת מייל לא תקינה: ${email}` };
    emails.set(email.toLowerCase(), registered.get(email.toLowerCase()) ?? email);
  }
  return { name, tax_id: text(body.tax_id, 20), contact_name: text(body.contact_name), phone: text(body.phone, 40), emails: [...emails.values()] };
}

/** מי יקבל ומי יאבד גישה, לפי מה שרשום היום בפרויקטים עצמם ולא במפעיל. */
export function accessChanges(projects: { operator_emails?: string[] }[], next: string[]): { gained: string[]; lost: string[] } {
  if (projects.length === 0) return { gained: [], lost: [] };
  const current = projects.map((p) => p.operator_emails ?? []);
  return {
    gained: next.filter((e) => current.some((list) => !list.includes(e))),
    lost: [...new Set(current.flat())].filter((e) => !next.includes(e)),
  };
}
