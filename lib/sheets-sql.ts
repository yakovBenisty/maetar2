// תרגום שאילתות ה-SELECT שכתובות בגיליונות ההתחשבנות (הכנסות משרד החינוך, A1:A4) לשאילתת
// קריאה ב-Mongo. מפרש רק את התחביר המצומצם שהגיליונות משתמשים בו; כל דבר אחר נדחה.

export const SHEET_COLLECTIONS = ['CHESHBONIT', 'MUCARIM', 'MUTAVIM', 'YADANIIM', 'SHARATIM'];
const FIELD = '[\\u0590-\\u05FFA-Za-z_][\\u0590-\\u05FFA-Za-z0-9_]*';

export interface SheetQuery {
  collection: string;
  /** לפי סדר אלפביתי — הסדר שהשרת הקודם החזיר, ושעליו נשענות הנוסחאות בגיליונות */
  columns: string[];
  filter: Record<string, unknown>;
}

function literal(raw: string): string | number | Date {
  // בגיליונות חסרה לפעמים המרכאה הסוגרת אחרי תאריך הסיום, ולכן מסירים מרכאות מכל צד בנפרד.
  const s = raw.trim().replace(/^'/, '').replace(/'$/, '').trim();
  if (!s) throw new Error('ערך חסר בתנאי');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error(`תאריך לא תקין: ${s}`);
    return d;
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/['"$;{}()]/.test(s)) throw new Error(`ערך לא נתמך: ${s}`);
  return s;
}

/** קודים שמורים לפעמים כמספר ולפעמים כטקסט. */
const both = (v: string | number | Date): (string | number | Date)[] => (typeof v === 'number' ? [v, String(v)] : [v]);

function condition(text: string): { field: string; test: unknown } {
  const inMatch = text.match(new RegExp(`^(${FIELD})\\s+IN\\s*\\(([^()]*)\\)$`, 'i'));
  if (inMatch) return { field: inMatch[1], test: { $in: inMatch[2].split(',').flatMap((v) => both(literal(v))) } };

  const cmp = text.match(new RegExp(`^(${FIELD})\\s*(>=|<=|!=|<>|=|>|<)\\s*(.+)$`));
  if (!cmp) throw new Error(`תנאי לא נתמך: ${text}`);
  const value = literal(cmp[3]);
  switch (cmp[2]) {
    case '=': return { field: cmp[1], test: { $in: both(value) } };
    case '!=': case '<>': return { field: cmp[1], test: { $nin: both(value) } };
    case '>=': return { field: cmp[1], test: { $gte: value } };
    case '<=': return { field: cmp[1], test: { $lte: value } };
    case '>': return { field: cmp[1], test: { $gt: value } };
    default: return { field: cmp[1], test: { $lt: value } };
  }
}

export function parseSheetSql(sql: string): SheetQuery {
  const m = sql.replace(/\s+/g, ' ').trim().replace(/;$/, '').match(/^SELECT (.+?) FROM (\w+) WHERE (.+)$/i);
  if (!m) throw new Error('פורמט נתמך: SELECT שדות FROM קובץ WHERE תנאים');

  const collection = m[2].toUpperCase();
  if (!SHEET_COLLECTIONS.includes(collection)) throw new Error(`קובץ לא מורשה: ${m[2]}`);

  const columns = m[1].split(',').map((f) => f.trim());
  const bad = columns.find((f) => !new RegExp(`^${FIELD}$`).test(f));
  if (bad !== undefined) throw new Error(`שדה לא נתמך: ${bad || '(ריק)'}`);

  const conditions = m[3].split(/ AND /i).map((c) => condition(c.trim()));
  // בלי סינון נושא שאילתה אחת הייתה מושכת קובץ שלם (מיליון שורות במוכרים).
  if (!conditions.some((c) => c.field === 'קוד_נושא' && typeof c.test === 'object' && c.test !== null && '$in' in c.test)) {
    throw new Error('חובה לסנן לפי קוד_נושא');
  }
  return {
    collection,
    columns: [...new Set(columns)].sort(),
    filter: { $and: conditions.map((c) => ({ [c.field]: c.test })) },
  };
}

export function toCell(v: unknown): string | number {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return v;
  return String(v);
}
