import type { SettlementLine } from '@/lib/settlement-lines';

function money(n: number): string {
  return (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const KIND_STYLE = {
  subtotal: 'font-bold bg-[#f6f8fa] border-b border-[#d1d9e0]',
  balance: 'font-bold bg-[#ddf4ff]',
} as const;

/** ההתחשבנות כחישוב אנכי: סימן, תיאור וסכום. */
export default function SettlementStatement({ lines, small }: { lines: SettlementLine[]; small?: boolean }) {
  const overpaid = (lines.at(-1)?.value ?? 0) < -0.005; // השורה האחרונה היא היתרה, אחרי תשלום או קיזוז שנרשם
  return (
    <div className="max-w-2xl">
      <table className={`w-full ${small ? 'text-xs' : 'text-sm'}`}>
        <tbody>
          {lines.map((l) => (
            <tr key={l.label} className={l.kind ? KIND_STYLE[l.kind] : ''}>
              <td className="w-8 px-2 py-1.5 text-center font-mono text-[#636c76]">{l.sign}</td>
              <th scope="row" className={`px-2 py-1.5 text-right text-[#1f2328] ${l.kind ? 'font-bold' : 'font-normal'}`}>{l.label}</th>
              <td dir="ltr" className={`px-2 py-1.5 text-right font-mono whitespace-nowrap ${l.value < -0.005 ? 'text-[#cf222e]' : 'text-[#1f2328]'}`}>{money(l.value)} ₪</td>
            </tr>
          ))}
        </tbody>
      </table>
      {overpaid && (
        <p className="mt-2 text-xs text-[#cf222e]">היתרה במינוס: מה ששולם וקוזז גבוה מהסכום שמגיע למפעיל.</p>
      )}
    </div>
  );
}
