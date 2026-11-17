// The steps that join the book to files on the phone: a backup with its photos, a restore with its photos, and the
// year-end PDF. Kept out of the screens so each step (and its Pro check) is tested on its own.
import { isPhotoData, type Photos, receiptNames, toBackup } from './backup';
import type { Business, Data } from './model';
import { sharePdf } from './pdf';
import { isPro, NEEDS_PRO } from './pro';
import { readReceipts, release, writeReceipts } from './receipts';
import { getData, replaceAllData } from './store';
import { tidyNow } from './tidy';
import { yearEndHtml, yearEndName } from './yearend';

/**
 * The backup text for the book as it is now, with its receipt photos. Always free. `missing` counts the photos that could not
 * be read on this phone (or are not a JPEG or PNG picture) and so are not in the file: the caller tells the user before saving.
 */
export async function backupText(): Promise<{ text: string; missing: number }> {
  const d = getData();
  const names = receiptNames(d);
  const read = await readReceipts(names);
  const photos = Object.fromEntries(Object.entries(read).filter(([n, v]) => isPhotoData(n, v)));
  return { text: toBackup(d, photos), missing: names.length - Object.keys(photos).length };
}

/**
 * Replaces the book with a checked backup. The photos are written first, so the restored entries never point at a photo
 * that isn't there; if the book can't be saved, the photos just written are removed by the tidy-up and nothing changed.
 * Never asks for Pro: a restored book keeps every source, trip and photo it had.
 */
export async function applyRestore(r: { data: Data; photos: Photos }): Promise<void> {
  const renamed = await writeReceipts(r.photos);
  const names = Object.keys(r.photos).map(n => renamed[n] ?? n);
  const entries = Object.keys(renamed).length
    ? r.data.entries.map(e => (e.receipts ? { ...e, receipts: e.receipts.map(n => renamed[n] ?? n) } : e))
    : r.data.entries;
  try {
    replaceAllData({ ...r.data, entries });
  } finally {
    release(names);
    tidyNow();
  }
}

/** Builds and shares the year-end PDF for one HMRC business (Pro). */
export async function shareYearEnd(bs: Business[], taxYear: number, todayDate: string): Promise<void> {
  const allowed = () => { if (!isPro()) throw new Error(NEEDS_PRO.pdf); };
  allowed();
  // Asked again just before the share sheet (rule 43l): Pro can change while the page is drawn.
  await sharePdf(yearEndHtml(getData(), bs, taxYear, todayDate), yearEndName(bs, taxYear), allowed);
}
