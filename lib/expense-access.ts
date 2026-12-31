import type { Db, Document } from 'mongodb';
import { ObjectId } from 'mongodb';
import { canManageSettlement, type SettlementRole } from './settlement-auth';
import type { ExpenseKind } from '@/app/api/expenses/mappings/route';

/** מה ספק מדווח ורואה. הוצאות הרשות וכספי ההורים גלויים לו רק כסכום בחישוב. */
export const OPERATOR_KINDS: ExpenseKind[] = ['operator_expense', 'reservation'];
const KINDS: ExpenseKind[] = [...OPERATOR_KINDS, 'rashut_expense', 'parent_payment'];

export interface AccessError { error: string; status: number }

export interface ProjectAccess {
  project: Document;
  isOperator: boolean;
  /** הוצאות שנטענו עד לזמן זה כבר נכללו בהודעת חיוב, ורק מנהל יכול לשנות אותן */
  settledUntil: Date | null;
}

/** הודעת חיוב שבוטלה או סומנה "לא שולם" אינה נועלת את ההוצאות שנכללו בה. */
async function getSettledUntil(db: Db, projectId: string): Promise<Date | null> {
  const run = await db
    .collection('SETTLEMENT_RUNS')
    .find({ project_id: projectId, source: { $ne: 'legacy_import' }, status: { $nin: ['not_paid', 'replaced'] } })
    .sort({ created_at: -1 })
    .limit(1)
    .next();
  return run?.created_at ?? null;
}

export async function getProjectAccess(
  db: Db,
  projectId: string,
  role: SettlementRole | null,
  email: string | null | undefined,
): Promise<ProjectAccess | AccessError> {
  if (!role) return { error: 'Forbidden', status: 403 };
  if (!ObjectId.isValid(projectId)) return { error: 'פרויקט לא נמצא', status: 404 };
  const project = await db.collection('PROJECTS').findOne({ _id: new ObjectId(projectId) });
  const isOperator = !canManageSettlement(role);
  // תשובה זהה לפרויקט שלא קיים ולפרויקט של ספק אחר
  if (!project || (isOperator && (!email || !(project.operator_emails ?? []).includes(email)))) {
    return { error: 'פרויקט לא נמצא', status: 404 };
  }
  return { project, isOperator, settledUntil: await getSettledUntil(db, projectId) };
}

export function checkWritable(access: ProjectAccess, kind: ExpenseKind): AccessError | null {
  if (!KINDS.includes(kind)) return { error: 'סוג הוצאה לא תקין', status: 400 };
  if (access.project.status === 'locked') return { error: 'הפרויקט נעול — לא ניתן לשנות נתונים', status: 400 };
  if (access.isOperator && !OPERATOR_KINDS.includes(kind)) return { error: 'אין הרשאה לסוג הוצאה זה', status: 403 };
  return null;
}

export const isSettled = (access: ProjectAccess, entry: Document): boolean =>
  !!access.settledUntil && entry.uploaded_at instanceof Date && entry.uploaded_at <= access.settledUntil;

/** בדיקה לפני שינוי או מחיקה של שורות קיימות. */
export function checkRemovable(access: ProjectAccess, entries: Document[]): AccessError | null {
  if (entries.some((e) => e.source === 'legacy_opening') && access.isOperator) {
    return { error: 'רק מנהל יכול לשנות יתרת פתיחה', status: 403 };
  }
  if (access.isOperator && entries.some((e) => isSettled(access, e))) {
    return { error: 'חלק מהשורות כבר נכללו בהודעת חיוב. רק מנהל יכול לשנות אותן.', status: 403 };
  }
  return null;
}

/** תיעוד שינוי או מחיקה, עם השורות כפי שהיו לפני הפעולה. */
export async function auditExpenses(
  db: Db,
  action: 'delete_row' | 'delete_file' | 'edit_row' | 'replace',
  projectId: string,
  before: Document[],
  by: string,
  after?: Document,
): Promise<void> {
  if (before.length === 0) return;
  const at = new Date();
  await db.collection('EXPENSE_AUDIT').insertMany(
    before.map(({ raw: _raw, ...entry }) => ({ project_id: projectId, action, entry, ...(after ? { after } : {}), by, at })),
  );
}

/**
 * הרשאה לשורה כללית (סכום ופרוט, בלי מזהה מסמך), מהגדרות המשתמש. נקראת מהמסד ולא מה-session,
 * כדי ששינוי יחול מיד. חלה על כולם, גם על מנהלים.
 */
export async function mayAddGeneral(db: Db, email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const user = await db.collection('USERS').findOne({ email }, { projection: { can_add_general: 1 } });
  return user?.can_add_general === true;
}

export const GENERAL_DENIED: AccessError = { error: 'שורה כללית (סכום ופרוט) מותרת רק למי שקיבל הרשאה במסך המשתמשים', status: 403 };
