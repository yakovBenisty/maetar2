// ערכי ברירת המחדל לפרויקט של השנה הבאה: השנה בשם, שנת התקציב והתאריכים מתקדמים בשנה.

const LETTERS: [number, string][] = [
  [400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'],
  [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א'],
];
const VALUE = new Map(LETTERS.map(([n, l]) => [l, n]));

function toLetters(n: number): string {
  let out = '';
  for (const [value, letter] of LETTERS) {
    if (n === 15 || n === 16) return out + (n === 15 ? 'טו' : 'טז');
    while (n >= value) { out += letter; n -= value; }
  }
  return out;
}

/** מקדם כל שנה בטקסט: תשפו ← תשפז, תשפ"ו ← תשפ"ז, 2026 ← 2027. טקסט בלי שנה חוזר כמו שהוא. */
export function advanceYear(text: string): string {
  return text
    .replace(/(?<![א-ת])תש[ט-צ]?(["״'׳]?)[א-צ](?![א-ת])/g, (year, quote: string) => {
      const letters = [...year].filter((c) => VALUE.has(c));
      const next = toLetters(letters.reduce((sum, c) => sum + VALUE.get(c)!, 0) + 1);
      return quote ? `${next.slice(0, -1)}${quote}${next.slice(-1)}` : next;
    })
    .replace(/(?<!\d)20\d\d(?!\d)/g, (y) => String(Number(y) + 1));
}

/** אותו יום בשנה הבאה, YYYY-MM-DD. 29 בפברואר הופך ל-28. */
export function advanceDate(date: string | Date): string {
  const [y, m, d] = new Date(date).toISOString().slice(0, 10).split('-').map(Number);
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + 1, m - 1, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

export interface NextYearForm { name: string; budget_year: string; date_from: string; date_to: string }

export const nextYearForm = (p: { name: string; budget_year: string; date_from: string; date_to: string }): NextYearForm => ({
  name: advanceYear(p.name),
  budget_year: advanceYear(p.budget_year),
  date_from: advanceDate(p.date_from),
  date_to: advanceDate(p.date_to),
});
