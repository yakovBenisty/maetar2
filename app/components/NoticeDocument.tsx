import type { Notice } from '@/lib/notices';
import { noticeDocument } from '@/lib/notice-document';

const cell = 'border border-black px-1.5 py-1 text-right';

/** מסמך ההדפסה של הודעת חיוב, במבנה ובעיצוב של לשונית "עדכני" שהמשתמשים מכירים. */
export default function NoticeDocument({ notice }: { notice: Notice }) {
  const doc = noticeDocument(notice);
  const value = (text: string) => <span dir="ltr">{text}</span>;
  return (
    <div className="bg-white text-black text-[11px] leading-snug [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" style={{ fontFamily: 'Arial, sans-serif' }}>
      <div className="flex justify-between"><span>בס&quot;ד</span><span>{doc.date}</span></div>
      <p className="my-3">{doc.intro}</p>
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="bg-[#bdbdbd] text-xs">
            <th className={`${cell} w-[17%]`}>פרוט</th>
            {doc.projects.map((name, i) => <th key={i} className={cell}>{name}</th>)}
            <th className={cell}>סה&quot;כ</th>
          </tr>
        </thead>
        <tbody>
          {doc.rows.map((row, i) => (
            <tr key={row.label} className={row.balance ? 'bg-[#dedede] font-bold' : i % 2 ? 'bg-[#f3f3f3]' : ''}>
              <th scope="row" className={`${cell} font-bold`}>{row.label}</th>
              {row.values.map((v, j) => <td key={j} className={`${cell} whitespace-nowrap`}>{value(v)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 inline-flex gap-6 bg-[#a2c4c9] px-3 py-1.5 text-sm font-bold"><span>סה&quot;כ להעברה</span>{value(doc.transfer)}</p>
      <p className="my-4 text-xs">{doc.request}</p>
      <table className="w-full table-fixed border-collapse break-inside-avoid">
        <tbody>
          {doc.bookkeeping.map((row) => (
            <tr key={row.label}>
              <th scope="row" className={`${cell} w-[17%] font-bold`}>{row.label}</th>
              {row.values.map((v, j) => <td key={j} className={`${cell} whitespace-nowrap`}>{value(v)}</td>)}
              <td />{/* מתחת לעמודת הסה"כ, כדי שכל סעיף יעמוד מתחת לפרויקט שלו */}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
