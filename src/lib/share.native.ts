// Getting files out of (and back into) the phone: the share sheet for the spreadsheets and backup; the file picker to restore.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { Share } from 'react-native';

// Rule 42w: files and folders Delete everything could not remove (the system still had them open), and a cache that could
// not be listed, are tried again on the next share and at the next launch (a note on disk says a clean-up is owed), so
// a deleted book's exports do not stay behind for good. A new file saved under an owed name is never deleted by the retry.
type Removable = { uri: string; exists: boolean; delete(): void };
const stuck = new Map<string, Removable>();
let clearPending = false;
const owed = () => new File(Paths.document, 'cleanup-owed');

function remove(f: Removable) {
  try { if (f.exists) f.delete(); stuck.delete(f.uri); } catch { stuck.set(f.uri, f); }
}

function noteOwed() {
  try {
    const n = owed();
    if (clearPending || stuck.size) { if (!n.exists) n.create(); } else if (n.exists) n.delete();
  } catch { /* the note backs up the in-memory list; this run still retries */ }
}

// The note on disk is read once per run (at launch or the first share): it speaks of an earlier run's files, so files
// made in this run are not wiped again because an old one is still stuck.
let lastRunChecked = false;

function retry() {
  let fromLastRun = false;
  if (!lastRunChecked) {
    lastRunChecked = true;
    try { fromLastRun = owed().exists; } catch {}
  }
  if (clearPending || fromLastRun) clearFiles();
  else { for (const f of [...stuck.values()]) remove(f); noteOwed(); }
}

/** At launch: finishes a clean-up Delete everything in an earlier run could not complete. */
export function finishCleanup() {
  retry();
}

/** True only when the share sheet says the file went somewhere; a cancelled sheet is false (rule 43r). */
export async function shareText(text: string, name: string, _mimeType: string): Promise<boolean> {
  retry();
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  // A new file is about to take this place: whatever was owed a deletion here has gone, and the new file must not be.
  stuck.delete(f.uri);
  noteOwed();
  f.create();
  await f.write(text);
  const r = await Share.share({ url: f.uri, title: name }, { subject: name });
  return r.action === Share.sharedAction;
}

/** Removes the copies of exports, backups and picked files left in the app's cache, so Delete everything leaves nothing. */
// Bumped by every Delete everything. A file still being made when it happens (the year-end PDF) checks this before it is
// shared, and is thrown away instead if a wipe came in meanwhile (rule 42w), as Dimroom does.
let wipes = 0;
export const wipeCount = () => wipes;

export function clearFiles() {
  wipes++;
  // Noted before anything is deleted, so an app closed halfway through still finishes at the next launch.
  try { if (!owed().exists) owed().create(); } catch {}
  let files: Removable[] = [];
  try { files = Paths.cache.list(); clearPending = false; } catch { clearPending = true; }
  for (const f of files) remove(f);
  for (const f of [...stuck.values()]) remove(f);
  noteOwed();
}

/** Lets the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri).textSync();
}
