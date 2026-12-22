import { auth } from '@/auth';
import { MAX_DOC_BYTES, type UserRef } from '@/lib/balancing';

/** The signed-in user, or null. */
export async function currentUser(): Promise<UserRef | null> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return null;
  const name = [session.user.firstName, session.user.lastName].filter(Boolean).join(' ') || session.user.name || email;
  return { email, name };
}

export interface BalancingInput {
  mosadCode: string;
  mosadName: string;
  amount: number;
  seifOverride: string | null;
  reason: string;
  fromSuggestion: boolean;
  file: File | null;
}

/** Reads and checks the editable fields of a balancing row from a multipart form. */
export function readBalancingForm(form: FormData): { input?: BalancingInput; error?: string } {
  const mosadCode = String(form.get('mosad_code') ?? '').trim();
  const mosadName = String(form.get('mosad_name') ?? '').trim();
  const amountRaw = String(form.get('amount') ?? '').replace(/,/g, '').trim();
  const amount = Number(amountRaw);
  const seif = String(form.get('seif_override') ?? '').trim();
  const reason = String(form.get('reason') ?? '').trim();
  const fromSuggestion = String(form.get('from_suggestion') ?? '') === 'true';
  const fileField = form.get('file');
  const file = fileField instanceof File && fileField.size > 0 ? fileField : null;

  if (!mosadCode || !/^\d+$/.test(mosadCode)) return { error: 'סמל מוסד חסר או לא תקין' };
  if (!amountRaw || isNaN(amount) || Math.abs(amount) < 0.01) return { error: 'סכום חסר או אפס' };
  if (!/^-?\d+(\.\d{1,2})?$/.test(amountRaw)) return { error: 'סכום לא תקין — עד שתי ספרות אחרי הנקודה' };
  if (seif && !/^[\d-]+$/.test(seif)) return { error: 'סעיף לא תקין — ספרות בלבד' };
  if (!reason) return { error: 'יש לכתוב הסבר לשורת האיזון' };
  if (file && file.size > MAX_DOC_BYTES) return { error: 'מסמך ההסבר גדול מ-10MB' };

  return {
    input: {
      mosadCode,
      mosadName,
      amount: Math.round(amount * 100) / 100,
      seifOverride: seif || null,
      reason,
      fromSuggestion,
      file,
    },
  };
}
