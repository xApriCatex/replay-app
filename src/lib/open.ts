// Opens the journal file on the phone once, before any screen reads it.
import { openDatabaseSync } from 'expo-sqlite';

import { type Db, openDb } from './journal';

let opened = false;
export function openJournal() {
  if (opened) return;
  openDb(openDatabaseSync('journal.db') as unknown as Db);
  opened = true;
}
