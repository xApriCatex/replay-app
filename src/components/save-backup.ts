// Save a backup, from Export or Settings. If some receipt photos could not be read on this phone, the user is told how many
// before anything is saved, and chooses whether to save the backup without them; a backup never quietly leaves photos out.
import { backupText } from '@/lib/files';
import { shareText, wipeCount } from '@/lib/share';

import { confirm, notify } from './confirm';

export const missingPhotosText = (n: number) =>
  `${n} receipt ${n === 1 ? "photo couldn't" : "photos couldn't"} be read on this phone, so the backup can't include ${n === 1 ? 'it' : 'them'}. Everything else will be in it.`;

export async function saveBackup(day: string): Promise<void> {
  try {
    // Delete everything tapped while the photos were being read (or while the question was up): the deleted book's
    // backup is dropped, never shared (rule 42w, as for the year-end PDF).
    const mine = wipeCount();
    const { text, missing } = await backupText();
    if (missing && !(await confirm('Some photos are missing', missingPhotosText(missing), 'Save without them'))) return;
    if (mine !== wipeCount()) return;
    await shareText(text, `replay-backup-${day}.json`, 'application/json');
  } catch (e) {
    notify("Couldn't create the backup", (e as Error).message);
  }
}
