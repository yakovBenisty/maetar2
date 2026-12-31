import type { Db } from 'mongodb'

/**
 * אינדקסים לשאילתות של דוח הבקרה, דוח הריכוז ובקרת הגנים. נוצרים פעם אחת בכל הפעלה של השרת,
 * ברקע (לא חוסמים בקשות). createIndex על אינדקס קיים לא עושה כלום, ולכן אפשר להריץ שוב בבטחה.
 * בלי האינדקסים כל השוואה בקובץ מפורט סורקת את כל הקולקשן (במוכרים — יותר ממיליון שורות).
 */

const TOPIC_MONTH_COLLECTIONS = [
  'CHESHBONIT', 'MUCARIM', 'SHARATIM', 'GY003', 'GY019', 'GY033', 'SHEFI', 'YADANIIM', 'MUTAVIM', 'HASAOT',
]
const INSTITUTION_COLLECTIONS = ['MUCARIM', 'SHARATIM']
const PERIOD_COLLECTIONS = ['AUTH_ITUR', 'AUTH_MAZEVET', 'AUTH_AMHI', 'AUTH_SHGUIM']

const globalIdx = global as typeof globalThis & { _indexesEnsured?: Promise<void> }

async function build(db: Db): Promise<void> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name))
  const jobs: [string, Record<string, 1>, string][] = [
    ...TOPIC_MONTH_COLLECTIONS.map(c => [c, { קוד_נושא: 1, חודש_חישוב: 1, חודש_תחולה: 1 }, 'topic_calc_tachula'] as [string, Record<string, 1>, string]),
    ...INSTITUTION_COLLECTIONS.map(c => [c, { סמל_מוסד: 1, חודש_תחולה: 1 }, 'mosad_tachula'] as [string, Record<string, 1>, string]),
    ...PERIOD_COLLECTIONS.map(c => [c, { period: 1 }, 'period'] as [string, Record<string, 1>, string]),
  ]
  for (const [coll, keys, name] of jobs) {
    if (!existing.has(coll)) continue
    const t = Date.now()
    try {
      await db.collection(coll).createIndex(keys, { name })
      const ms = Date.now() - t
      if (ms > 500) console.log(`[indexes] ${coll}.${name} built in ${ms}ms`)
    } catch (e) {
      console.error(`[indexes] ${coll}.${name} failed:`, e instanceof Error ? e.message : e)
    }
  }
  try {
    // הודעת חיוב ממתינה אחת לפרויקט — ראו app/api/settlement/runs
    await db.collection('SETTLEMENT_RUNS').createIndex({ project_id: 1 }, { name: 'one_pending', unique: true, partialFilterExpression: { status: 'pending' } })
    await db.collection('EXPENSE_ENTRIES').createIndex({ project_id: 1, kind: 1 }, { name: 'project_kind' })
    // חיפוש אותו מסמך בפרויקטים אחרים — ראו lib/expense-duplicates.ts
    await db.collection('EXPENSE_ENTRIES').createIndex({ invoice_number: 1 }, { name: 'invoice_number' })
    await db.collection('EXPENSE_ENTRIES').createIndex({ tz: 1 }, { name: 'tz' })
  } catch (e) {
    console.error('[indexes] settlement failed:', e instanceof Error ? e.message : e)
  }
  console.log('[indexes] ensured')
}

/** מפעיל את בניית האינדקסים פעם אחת לתהליך; לא ממתין לסיום. */
export function ensureIndexes(db: Db): void {
  if (globalIdx._indexesEnsured) return
  globalIdx._indexesEnsured = build(db).catch(e => console.error('[indexes]', e))
}
