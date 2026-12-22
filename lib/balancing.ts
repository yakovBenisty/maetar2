import { GridFSBucket, ObjectId, type Db } from 'mongodb';
import { resolveSeif, type MosadData, type NoseData } from '@/lib/command-seif';

/**
 * Balancing rows (שורות איזון).
 *
 * A topic of type 'מוסדות' enters the command only when the invoice amount (CHESHBONIT) equals the
 * detail files (MUCARIM / SHARATIM, plus YADANIIM) exactly. When the Ministry drops an institution
 * from the detail file (e.g. it paid the institution last month and removed it this month), the
 * invoice carries the reversal but the detail file does not, and the whole topic is rejected.
 *
 * A balancing row is a permanent, documented line the user adds for a topic + month of applicability
 * in a given calculation month. Every run of that calculation month includes it. Rules:
 *  - The rows of a topic may never go beyond the open gap between the invoice and the detail files:
 *    same sign as the gap, and never larger. The command therefore never exceeds the invoice.
 *  - Each row must carry an explanation document.
 *  - If the topic does not balance with the rows (e.g. the detail file was re-imported and now covers
 *    the institution), the run rejects the topic and asks the user to decide.
 */

export const BALANCING_COLLECTION = 'BALANCING_ROWS';
export const BALANCING_BUCKET = 'balancing_docs';
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
/** Guards against floating-point noise only; not an allowed money difference. */
export const TOLERANCE = 0.005;

export interface UserRef {
  email: string;
  name: string;
}

export interface BalancingDocument {
  file_id: ObjectId;
  filename: string;
  content_type: string;
  size: number;
  uploaded_at: Date;
  uploaded_by: UserRef;
}

export interface BalancingHistoryEntry {
  at: Date;
  by: UserRef;
  action: 'create' | 'update' | 'delete';
  before?: Record<string, unknown>;
}

export interface BalancingRow {
  _id?: ObjectId;
  calc_month: Date;
  קוד_נושא: string;
  חודש_תחולה: Date;
  סמל_מוסד: string;
  שם_מוסד: string;
  /** Signed amount, in the same units as הפרש_מחושב of the detail files. */
  סכום: number;
  /** Ledger account chosen by the user; null = the institution's account for the topic. */
  seif_override: string | null;
  reason: string;
  from_suggestion: boolean;
  document: BalancingDocument;
  created_at: Date;
  created_by: UserRef;
  updated_at?: Date;
  updated_by?: UserRef;
  deleted_at?: Date | null;
  deleted_by?: UserRef;
  history: BalancingHistoryEntry[];
}

export interface DetailDoc {
  קוד_נושא?: string | number;
  סמל_מוסד?: string | number;
  שם_מוסד?: string;
  חודש_חישוב?: Date | string | null;
  חודש_תחולה?: Date | string | null;
  הפרש_מחושב?: number | null;
  סכום_מחושב?: number | null;
  [key: string]: unknown;
}

export interface CheshbonitDoc {
  קוד_נושא?: string | number;
  תאור_נושא?: string;
  חודש_תחולה?: Date | string | null;
  יתרת_ביצוע_החודש?: number | null;
  [key: string]: unknown;
}

// ─── Small helpers ────────────────────────────────────────────────────────────

export function monthKey(d: Date | string | null | undefined): string {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  return `${dt.getUTCMonth() + 1}/${dt.getUTCFullYear()}`;
}

/** 'YYYY-MM' → first day of the month, UTC. */
export function parseYearMonth(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return new Date(Date.UTC(Number(m[1]), month - 1, 1));
}

export function toYearMonth(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function codeVariants(code: string): (string | number)[] {
  const n = Number(code);
  return code !== '' && !isNaN(n) ? [code, n] : [code];
}

// ─── Matching (shared with /api/process) ──────────────────────────────────────

/**
 * Which detail rows back an invoice line: MUCARIM first, SHARATIM otherwise; rows with
 * הפרש_מחושב = 0 are ignored. Same rule the command run uses.
 */
export function selectSourceRows(
  mucarim: DetailDoc[],
  sharatim: DetailDoc[],
  code: string,
  tchulaKey: string
): { rows: DetailDoc[]; sourceName: string; collection: 'MUCARIM' | 'SHARATIM' | null } {
  const pick = (rows: DetailDoc[]) => rows.filter(
    (r) => String(r['קוד_נושא'] ?? '') === code &&
           monthKey(r['חודש_תחולה']) === tchulaKey &&
           Number(r['הפרש_מחושב'] ?? 0) !== 0
  );
  const mucarimRows = pick(mucarim);
  if (mucarimRows.length > 0) return { rows: mucarimRows, sourceName: 'מוכרים', collection: 'MUCARIM' };
  const sharatimRows = pick(sharatim);
  if (sharatimRows.length > 0) return { rows: sharatimRows, sourceName: 'שרתים מזכירים', collection: 'SHARATIM' };
  return { rows: [], sourceName: 'מוכרים', collection: null };
}

export function selectYadaniRows(yadaniim: DetailDoc[], code: string, tchulaKey: string): DetailDoc[] {
  return yadaniim.filter(
    (r) => String(r['קוד_נושא'] ?? '') === code &&
           monthKey(r['חודש_תחולה']) === tchulaKey &&
           Number(r['סכום_מחושב'] ?? 0) !== 0
  );
}

export type MatchKind = 'base' | 'base+yadani' | 'base+bal' | 'base+yadani+bal' | 'none';

/**
 * Exact match between the invoice and the detail files. Without balancing rows this is the run's
 * long-standing rule. With balancing rows, the topic matches only if the rows close it exactly.
 */
export function matchTopic(invoice: number, base: number, yadani: number, balancing: number): MatchKind {
  const eq = (x: number) => Math.abs(invoice - x) <= TOLERANCE;
  if (Math.abs(balancing) <= TOLERANCE) {
    if (eq(base)) return 'base';
    if (eq(base + yadani)) return 'base+yadani';
    return 'none';
  }
  if (eq(base + balancing)) return 'base+bal';
  if (eq(base + yadani + balancing)) return 'base+yadani+bal';
  return 'none';
}

/** The open gaps the balancing rows may close: invoice − details, with and without YADANIIM. */
export function openGaps(invoice: number, base: number, yadani: number): number[] {
  const gaps = [invoice - base];
  if (Math.abs(yadani) > TOLERANCE) gaps.push(invoice - base - yadani);
  return gaps.filter((g) => Math.abs(g) > TOLERANCE).map(round2);
}

/**
 * The cap: the balancing rows of a topic together must have the sign of an open gap and must not
 * be larger than it. Returns an error message, or null when allowed.
 */
export function validateBalancingTotal(invoice: number, base: number, yadani: number, total: number): string | null {
  const gaps = openGaps(invoice, base, yadani);
  if (gaps.length === 0) {
    return 'הנושא כבר מאוזן מול החשבונית — אין הפרש פתוח לשורת איזון';
  }
  if (Math.abs(total) <= TOLERANCE) return null;
  const fits = gaps.some((g) => Math.sign(g) === Math.sign(total) && Math.abs(total) <= Math.abs(g) + TOLERANCE);
  if (fits) return null;
  const sameSign = gaps.filter((g) => Math.sign(g) === Math.sign(total));
  if (sameSign.length === 0) {
    return `כיוון שורות האיזון (${total.toFixed(2)}) הפוך להפרש הפתוח (${gaps[0].toFixed(2)})`;
  }
  const max = Math.max(...sameSign.map(Math.abs));
  return `סכום שורות האיזון (${total.toFixed(2)}) עולה על ההפרש הפתוח מול החשבונית (${(Math.sign(total) * max).toFixed(2)}). אסור לרשום יותר מהסכום שבקובץ החשבוניות`;
}

// ─── Gaps per topic ───────────────────────────────────────────────────────────

export interface BalancingSuggestion {
  סמל_מוסד: string;
  שם_מוסד: string;
  סכום: number;
  prev_calc_month: string;   // 'YYYY-MM'
  prev_amount: number;
  source: string;
}

export interface TopicGap {
  key: string;
  קוד_נושא: string;
  שם_נושא: string;
  direction: 'חובה' | 'זכות';
  חודש_תחולה: string;        // 'YYYY-MM'
  invoice: number;
  base: number;
  yadani: number;
  balancing: number;
  sourceName: string;
  match: MatchKind;
  /** invoice − details − balancing (the smaller of with / without YADANIIM). 0 when matched. */
  remaining: number;
  /** The most the balancing rows may add up to, signed (0 when the topic needs no balancing). */
  max_balancing: number;
  status: 'open' | 'balanced' | 'conflict';
  suggestions: BalancingSuggestion[];
  rows: (BalancingRow & { default_seif: string | null; mosad_known: boolean })[];
}

interface GapContext {
  noseMap: Record<string, NoseData>;
  mosdotMap: Record<string, MosadData>;
  cheshbonit: CheshbonitDoc[];
  mucarim: DetailDoc[];
  sharatim: DetailDoc[];
  yadaniim: DetailDoc[];
  balancing: BalancingRow[];
}

async function loadContext(db: Db, calcDate: Date): Promise<GapContext> {
  const [noseme, cheshbonit, balancing] = await Promise.all([
    db.collection('NOSEME').find({}).toArray() as unknown as Promise<NoseData[]>,
    db.collection('CHESHBONIT').find({ חודש_חישוב: calcDate }).toArray() as unknown as Promise<CheshbonitDoc[]>,
    db.collection(BALANCING_COLLECTION).find({ calc_month: calcDate, deleted_at: null }).toArray() as unknown as Promise<BalancingRow[]>,
  ]);
  const noseMap: Record<string, NoseData> = {};
  for (const n of noseme) noseMap[String(n.code)] = n;

  const codes = new Set<string>();
  for (const inv of cheshbonit) {
    const code = String(inv['קוד_נושא'] ?? '');
    if (noseMap[code]?.table_type === 'מוסדות') codes.add(code);
  }
  for (const b of balancing) codes.add(String(b['קוד_נושא']));
  const codeFilter = { $in: [...codes].flatMap(codeVariants) };

  const [mucarim, sharatim, yadaniim] = codes.size === 0 ? [[], [], []] : await Promise.all([
    db.collection('MUCARIM').find({ חודש_חישוב: calcDate, קוד_נושא: codeFilter }).toArray() as unknown as Promise<DetailDoc[]>,
    db.collection('SHARATIM').find({ חודש_חישוב: calcDate, קוד_נושא: codeFilter }).toArray() as unknown as Promise<DetailDoc[]>,
    db.collection('YADANIIM').find({ חודש_חישוב: calcDate, קוד_נושא: codeFilter }).toArray() as unknown as Promise<DetailDoc[]>,
  ]);

  const mosadIds = new Set(balancing.map((b) => String(b['סמל_מוסד'])));
  const mosdot = mosadIds.size === 0 ? [] : await db.collection('MOSDOT')
    .find({ code: { $in: [...mosadIds].flatMap(codeVariants) } }).toArray() as unknown as MosadData[];
  const mosdotMap: Record<string, MosadData> = {};
  for (const m of mosdot) mosdotMap[String(m.code)] = m;

  return { noseMap, mosdotMap, cheshbonit, mucarim, sharatim, yadaniim, balancing };
}

/**
 * Institutions paid last time for this topic + month of applicability that are missing from this
 * month's detail file. Each gets a suggested balancing row reversing what it was paid.
 */
async function suggestFor(
  db: Db,
  calcDate: Date,
  code: string,
  tchula: Date,
  current: { collection: 'MUCARIM' | 'SHARATIM' | null },
  ctx: GapContext,
  alreadyBalanced: Set<string>
): Promise<BalancingSuggestion[]> {
  const collections: ('MUCARIM' | 'SHARATIM')[] = current.collection ? [current.collection] : ['MUCARIM', 'SHARATIM'];
  for (const coll of collections) {
    const filter = { קוד_נושא: { $in: codeVariants(code) }, חודש_תחולה: tchula, חודש_חישוב: { $lt: calcDate } };
    const latest = await db.collection(coll).find(filter).sort({ חודש_חישוב: -1 }).limit(1).toArray();
    if (latest.length === 0) continue;
    const prevCalc = latest[0]['חודש_חישוב'];
    const prevRows = await db.collection(coll).find({ ...filter, חודש_חישוב: prevCalc }).toArray() as unknown as DetailDoc[];

    const tchulaKey = monthKey(tchula);
    const nowRows = (coll === 'MUCARIM' ? ctx.mucarim : ctx.sharatim)
      .filter((r) => String(r['קוד_נושא'] ?? '') === code && monthKey(r['חודש_תחולה']) === tchulaKey);
    const present = new Set(nowRows.map((r) => String(r['סמל_מוסד'] ?? '')));

    const prevByMosad: Record<string, { name: string; total: number }> = {};
    for (const r of prevRows) {
      const id = String(r['סמל_מוסד'] ?? '');
      if (!id) continue;
      if (!prevByMosad[id]) prevByMosad[id] = { name: String(r['שם_מוסד'] ?? ''), total: 0 };
      prevByMosad[id].total += Number(r['סכום_מחושב'] ?? 0);
    }

    const out: BalancingSuggestion[] = [];
    for (const [id, p] of Object.entries(prevByMosad)) {
      if (present.has(id) || alreadyBalanced.has(id)) continue;
      const prevAmount = round2(p.total);
      if (Math.abs(prevAmount) <= TOLERANCE) continue;
      out.push({
        סמל_מוסד: id,
        שם_מוסד: p.name,
        סכום: -prevAmount,
        prev_calc_month: prevCalc instanceof Date ? toYearMonth(prevCalc) : String(prevCalc ?? ''),
        prev_amount: prevAmount,
        source: coll === 'MUCARIM' ? 'מוכרים' : 'שרתים מזכירים',
      });
    }
    return out;
  }
  return [];
}

/**
 * Every 'מוסדות' topic + month of applicability of the calculation month that is either not
 * matched against the invoice, or has balancing rows. Same matching rules as the command run.
 */
export async function computeGaps(db: Db, calcDate: Date): Promise<TopicGap[]> {
  const ctx = await loadContext(db, calcDate);

  const byKey: Record<string, { code: string; tchula: Date; invoice: number; name: string }> = {};
  for (const inv of ctx.cheshbonit) {
    const code = String(inv['קוד_נושא'] ?? '');
    const hefresh = Number(inv['יתרת_ביצוע_החודש'] ?? 0);
    if (!code || hefresh === 0) continue;
    if (ctx.noseMap[code]?.table_type !== 'מוסדות') continue;
    const tchulaRaw = inv['חודש_תחולה'];
    if (!tchulaRaw) continue;
    const tchula = tchulaRaw instanceof Date ? tchulaRaw : new Date(tchulaRaw);
    if (isNaN(tchula.getTime())) continue;
    const key = `${code}|${monthKey(tchula)}`;
    if (!byKey[key]) byKey[key] = { code, tchula, invoice: 0, name: String(inv['תאור_נושא'] ?? '') };
    byKey[key].invoice += hefresh;
  }
  // Balancing rows whose invoice line no longer exists still have to be shown.
  for (const b of ctx.balancing) {
    const key = `${b['קוד_נושא']}|${monthKey(b['חודש_תחולה'])}`;
    if (!byKey[key]) byKey[key] = { code: String(b['קוד_נושא']), tchula: b['חודש_תחולה'], invoice: 0, name: '' };
  }

  const gaps: TopicGap[] = [];
  for (const [key, t] of Object.entries(byKey)) {
    const tchulaKey = monthKey(t.tchula);
    const nose = ctx.noseMap[t.code];
    const source = selectSourceRows(ctx.mucarim, ctx.sharatim, t.code, tchulaKey);
    const base = source.rows.reduce((s, r) => s + Number(r['הפרש_מחושב'] ?? 0), 0);
    const yadani = selectYadaniRows(ctx.yadaniim, t.code, tchulaKey).reduce((s, r) => s + Number(r['סכום_מחושב'] ?? 0), 0);
    const rows = ctx.balancing.filter((b) => `${b['קוד_נושא']}|${monthKey(b['חודש_תחולה'])}` === key);
    const balancing = rows.reduce((s, b) => s + Number(b['סכום'] ?? 0), 0);
    const match = matchTopic(t.invoice, base, yadani, balancing);
    if (match !== 'none' && rows.length === 0) continue;

    const remaining = match !== 'none' ? 0 : round2(
      [t.invoice - base - balancing, t.invoice - base - yadani - balancing]
        .reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
    );
    const gapsOpen = openGaps(t.invoice, base, yadani);
    const max = gapsOpen.length === 0 ? 0 : gapsOpen.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));

    const isDebit = nose?.direction === 'חובה';
    const alreadyBalanced = new Set(rows.map((r) => String(r['סמל_מוסד'])));
    const suggestions = match === 'none'
      ? await suggestFor(db, calcDate, t.code, t.tchula, source, ctx, alreadyBalanced)
      : [];

    gaps.push({
      key,
      קוד_נושא: t.code,
      שם_נושא: String(nose?.name ?? t.name ?? ''),
      direction: isDebit ? 'חובה' : 'זכות',
      חודש_תחולה: toYearMonth(t.tchula),
      invoice: round2(t.invoice),
      base: round2(base),
      yadani: round2(yadani),
      balancing: round2(balancing),
      sourceName: source.sourceName,
      match,
      remaining,
      max_balancing: round2(max),
      status: match === 'none' ? (rows.length > 0 ? 'conflict' : 'open') : 'balanced',
      suggestions,
      rows: rows.map((r) => {
        const mosad = ctx.mosdotMap[String(r['סמל_מוסד'])] ?? null;
        const seif = nose ? resolveSeif(nose, mosad, isDebit) : null;
        return { ...r, default_seif: seif ? (seif.hova ?? seif.zhut) : null, mosad_known: !!mosad };
      }),
    });
  }

  gaps.sort((a, b) => a['קוד_נושא'].localeCompare(b['קוד_נושא']) || a['חודש_תחולה'].localeCompare(b['חודש_תחולה']));
  return gaps;
}

/** Amounts of a topic + month of applicability, for the cap check when saving a row. */
export async function topicTotals(db: Db, calcDate: Date, code: string, tchula: Date) {
  const ctx = await loadContext(db, calcDate);
  const tchulaKey = monthKey(tchula);
  const nose = ctx.noseMap[code] ?? null;
  const invoice = ctx.cheshbonit
    .filter((inv) => String(inv['קוד_נושא'] ?? '') === code && monthKey(inv['חודש_תחולה']) === tchulaKey)
    .reduce((s, inv) => s + Number(inv['יתרת_ביצוע_החודש'] ?? 0), 0);
  const source = selectSourceRows(ctx.mucarim, ctx.sharatim, code, tchulaKey);
  const base = source.rows.reduce((s, r) => s + Number(r['הפרש_מחושב'] ?? 0), 0);
  const yadani = selectYadaniRows(ctx.yadaniim, code, tchulaKey).reduce((s, r) => s + Number(r['סכום_מחושב'] ?? 0), 0);
  const rows = ctx.balancing.filter((b) => String(b['קוד_נושא']) === code && monthKey(b['חודש_תחולה']) === tchulaKey);
  return { nose, invoice, base, yadani, rows };
}

// ─── Documents (GridFS) ───────────────────────────────────────────────────────

export async function saveDocument(db: Db, file: File, by: UserRef): Promise<BalancingDocument> {
  const bucket = new GridFSBucket(db, { bucketName: BALANCING_BUCKET });
  const filename = (file.name ?? 'document').split('/').pop()!.split('\\').pop()!;
  const contentType = file.type || 'application/octet-stream';
  const buffer = Buffer.from(await file.arrayBuffer());
  const stream = bucket.openUploadStream(filename, { metadata: { contentType, uploaded_by: by.email } });
  await new Promise<void>((resolve, reject) => {
    stream.once('finish', () => resolve());
    stream.once('error', reject);
    stream.end(buffer);
  });
  return {
    file_id: stream.id as ObjectId,
    filename,
    content_type: contentType,
    size: buffer.length,
    uploaded_at: new Date(),
    uploaded_by: by,
  };
}

export async function readDocument(db: Db, fileId: ObjectId): Promise<Buffer> {
  const bucket = new GridFSBucket(db, { bucketName: BALANCING_BUCKET });
  const chunks: Buffer[] = [];
  for await (const chunk of bucket.openDownloadStream(fileId)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}
