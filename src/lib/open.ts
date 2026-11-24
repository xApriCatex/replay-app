// Opens the journal file on the phone once, before any screen reads it.
import { openDatabaseSync } from 'expo-sqlite';

import { type Db, openDb } from './journal';

let opened = false;
/**
 * Opens the journal file. Throws if it cannot be opened (locked, damaged, no space): the caller shows that with Try
 * again, and the file is closed again untouched, never read as an empty journal (QA sweep 2026-11-24, B03).
 */
export function openJournal() {
  if (opened) return;
  const file = openDatabaseSync('journal.db');
  try {
    openDb(file as unknown as Db);
  } catch (e) {
    try { file.closeSync(); } catch { /* already unusable */ }
    throw e;
  }
  opened = true;
}
