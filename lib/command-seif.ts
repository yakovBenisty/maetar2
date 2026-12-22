/**
 * Resolving the ledger account (סעיף) of a command line. Shared by the command run (/api/process)
 * and the balancing rows (lib/balancing.ts), so a balancing row gets exactly the account a regular
 * row of the same institution and topic would get.
 */

export interface NoseData {
  code: string | number;
  name?: string;
  table_type?: string;       // 'שונות' | 'מוסדות'
  direction?: string;        // 'חובה' | 'זכות'
  seif?: string | number;    // direct account for 'שונות' topics
  mosad_col_name?: string;   // MOSDOT column holding the account, for 'מוסדות' topics
  seif_hova?: string | number | null;  // legacy fallback
  seif_zhut?: string | number | null;  // legacy fallback
  [key: string]: unknown;
}

export interface MosadData {
  code: string | number;
  name?: string;
  [key: string]: unknown;
}

export interface SeifLog {
  type: 'error' | 'warning' | 'info';
  קוד_נושא: string | number;
  message: string;
}

// Hebrew column names (as they arrive from Excel / Google Sheets) mapped to MongoDB field names
export const HEBREW_COL_TO_FIELD: Record<string, string> = {
  'ניהול עצמי': 'nihul_atsmi',
  'הזנה':       'hazana',
  'קרב':        'krav',
  'שכר':        'sachar',
  'סעיף זכות':  'seif_zhut',
  'סעיף חובה':  'seif_hova',
  'פרויקטים':   'projects',
};

export function resolveSeif(
  nose: NoseData,
  mosad: MosadData | null,
  isDebit: boolean,
  logs?: SeifLog[],
  context?: string
): { hova: string | null; zhut: string | null; colName: string } | null {
  if (nose.table_type === 'שונות') {
    const seif = nose.seif != null && nose.seif !== '' ? String(nose.seif) : null;
    if (!seif) return null;
    return isDebit ? { hova: seif, zhut: null, colName: 'seif' } : { hova: null, zhut: seif, colName: 'seif' };
  }

  const rawCol = nose.mosad_col_name?.trim() || '';
  const colName = HEBREW_COL_TO_FIELD[rawCol] || rawCol || (isDebit ? 'seif_hova' : 'seif_zhut');

  if (!mosad) return null;
  const val = mosad[colName];
  if (val === null || val === undefined || val === '') {
    if (logs && context) {
      logs.push({ type: 'error', קוד_נושא: context, message: `סעיף חסר | עמודה: ${rawCol} (שדה: ${colName})` });
    }
    return null;
  }
  const seif = String(val);
  return isDebit ? { hova: seif, zhut: null, colName } : { hova: null, zhut: seif, colName };
}
