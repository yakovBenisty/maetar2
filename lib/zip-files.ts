import AdmZip from 'adm-zip';
import type { ImportInputFile, ImportSummaryItem } from './import-engine';

// Limits against a malformed or oversized archive (zip bomb): total uncompressed bytes and entry count.
const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const MAX_ENTRIES = 2000;

export interface ExpandResult {
  files: ImportInputFile[];
  problems: ImportSummaryItem[];
}

const baseName = (name: string) => name.split('/').pop()?.split('\\').pop() ?? name;
const isZip = (name: string) => name.toLowerCase().endsWith('.zip');
const isCsv = (name: string) => name.toLowerCase().endsWith('.csv');

/**
 * Replaces every .zip among the uploaded files with the CSV files inside it
 * (including sub-folders and zips nested one level deep). Other files pass through unchanged.
 * Duplicate CSV names are kept once; problems are returned as summary rows for the results table.
 */
export function expandZipFiles(input: ImportInputFile[]): ExpandResult {
  const files: ImportInputFile[] = [];
  const problems: ImportSummaryItem[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;
  let entries = 0;

  const addCsv = (filename: string, buffer: Buffer, from: string) => {
    const name = baseName(filename);
    if (seen.has(name.toLowerCase())) {
      problems.push({ filename: name, collection: '—', rows: 0, status: 'skipped', error: `קובץ כפול (${from}) — נטען פעם אחת בלבד` });
      return;
    }
    seen.add(name.toLowerCase());
    files.push({ filename: name, buffer });
  };

  const openZip = (buffer: Buffer, zipName: string, depth: number) => {
    let zip: AdmZip;
    try {
      zip = new AdmZip(buffer);
    } catch {
      problems.push({ filename: zipName, collection: 'ZIP', rows: 0, status: 'error', error: 'קובץ ה-ZIP פגום או אינו ZIP תקין' });
      return;
    }
    let csvCount = 0;
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      const name = entry.entryName;
      if (!isCsv(name) && !isZip(name)) continue;
      entries++;
      totalBytes += entry.header.size;
      if (entries > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) {
        throw new Error(`קובץ ה-ZIP ${zipName} גדול מדי לפתיחה (מעל ${MAX_ENTRIES} קבצים או ${MAX_TOTAL_BYTES / 1048576}MB אחרי חילוץ)`);
      }
      if (isZip(name)) {
        if (depth >= 1) {
          problems.push({ filename: `${zipName} › ${baseName(name)}`, collection: 'ZIP', rows: 0, status: 'skipped', error: 'ZIP בתוך ZIP בעומק שני — לא נפתח' });
          continue;
        }
        openZip(entry.getData(), `${zipName} › ${baseName(name)}`, depth + 1);
        csvCount++;
        continue;
      }
      addCsv(name, entry.getData(), zipName);
      csvCount++;
    }
    if (csvCount === 0) {
      problems.push({ filename: zipName, collection: 'ZIP', rows: 0, status: 'error', error: 'לא נמצאו קבצי CSV בתוך ה-ZIP' });
    }
  };

  for (const file of input) {
    const name = baseName(file.filename);
    if (isZip(name)) openZip(file.buffer, name, 0);
    else if (isCsv(name)) addCsv(name, file.buffer, 'בתיקייה');
  }
  return { files, problems };
}
