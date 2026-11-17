// The journal on the phone: entries, their edit history and the few settings. One SQLite file, written straight away
// on every change (inside one transaction with the entry's text), so nothing that reached the screen is lost if the
// app is closed or killed. Deleted history and overwritten text are zeroed on disk (secure_delete), and the journal
// uses a rollback file that is removed after every save rather than a write-ahead log (which would keep old pages,
// including words deleted from text-only entries, until a checkpoint), so "forget" leaves nothing the app can read back. The file itself is locked whenever the phone is locked
// (app.json: default data protection Complete).
import type { Edit } from './edits';

/** The few calls used from expo-sqlite's synchronous API (tests pass Node's own SQLite with the same shape). */
export interface Db {
  execSync(sql: string): void;
  runSync(sql: string, params?: (string | number | null)[]): unknown;
  getAllSync<T>(sql: string, params?: (string | number | null)[]): T[];
  getFirstSync<T>(sql: string, params?: (string | number | null)[]): T | null;
  withTransactionSync(fn: () => void): void;
}

export type HistoryMode = 'always' | 'never' | 'ask';
export type Entry = {
  id: string;
  created: number;
  updated: number;
  text: string;
  /** 1 while the entry keeps its writing history. */
  history: number;
  /** The text when recording began (empty for an entry recorded from the start). */
  base: string;
  edits: number;
  lastT: number;
};

let db: Db | undefined;

export function openDb(d: Db) {
  db = d;
  d.execSync(`
    PRAGMA journal_mode = DELETE;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL, text TEXT NOT NULL,
      history INTEGER NOT NULL, base TEXT NOT NULL DEFAULT '', edits INTEGER NOT NULL DEFAULT 0, lastT REAL NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS edits (
      entry TEXT NOT NULL, seq INTEGER NOT NULL, t REAL NOT NULL, at INTEGER NOT NULL, rm TEXT NOT NULL, ins TEXT NOT NULL,
      PRIMARY KEY (entry, seq));
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
}

function D(): Db {
  if (!db) throw new Error('journal not open');
  return db;
}

export function getSetting(k: string): string | undefined {
  return D().getFirstSync<{ v: string }>('SELECT v FROM settings WHERE k = ?', [k])?.v;
}
export function setSetting(k: string, v: string) {
  D().runSync('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [k, v]);
}
export function historyMode(): HistoryMode | undefined {
  const v = getSetting('historyMode');
  return v === 'always' || v === 'never' || v === 'ask' ? v : undefined;
}

export type Summary = Pick<Entry, 'id' | 'created' | 'updated' | 'history' | 'edits'> & { first: string };
export function listEntries(): Summary[] {
  return D().getAllSync<Summary>(
    `SELECT id, created, updated, history, edits, substr(text, 1, 200) AS first FROM entries ORDER BY created DESC`);
}

export function getEntry(id: string): Entry | undefined {
  return D().getFirstSync<Entry>('SELECT * FROM entries WHERE id = ?', [id]) ?? undefined;
}

export function loadEdits(id: string): Edit[] {
  return D().getAllSync<Edit>('SELECT t, at, rm, ins FROM edits WHERE entry = ? ORDER BY seq', [id]);
}

let counter = 0;
export function createEntry(history: boolean, now = Date.now()): string {
  const id = `${now.toString(36)}-${(counter++).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  D().runSync('INSERT INTO entries (id, created, updated, text, history, base, edits, lastT) VALUES (?, ?, ?, ?, ?, ?, 0, 0)',
    [id, now, now, '', history ? 1 : 0, '']);
  return id;
}

/** Stores one edit and the entry's new text together. */
export function recordEdit(id: string, e: Edit, text: string) {
  const d = D();
  d.withTransactionSync(() => {
    const row = d.getFirstSync<{ edits: number; history: number }>('SELECT edits, history FROM entries WHERE id = ?', [id]);
    if (!row) throw new Error('entry not found');
    if (row.history) {
      d.runSync('INSERT INTO edits (entry, seq, t, at, rm, ins) VALUES (?, ?, ?, ?, ?, ?)', [id, row.edits, e.t, e.at, e.rm, e.ins]);
      d.runSync('UPDATE entries SET text = ?, updated = ?, edits = edits + 1, lastT = ? WHERE id = ?', [text, Math.round(e.t), e.t, id]);
    } else {
      d.runSync('UPDATE entries SET text = ?, updated = ? WHERE id = ?', [text, Math.round(e.t), id]);
    }
  });
}

/** Keeps the text and drops every trace of how it was written. */
export function forgetHistory(id: string) {
  const d = D();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM edits WHERE entry = ?', [id]);
    d.runSync("UPDATE entries SET history = 0, base = '', edits = 0, lastT = 0 WHERE id = ?", [id]);
  });
  scrub();
}

/** Starts keeping history from the text as it is now. */
export function startHistory(id: string) {
  D().runSync('UPDATE entries SET history = 1, base = text WHERE id = ? AND history = 0', [id]);
}

export function deleteEntry(id: string) {
  const d = D();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM edits WHERE entry = ?', [id]);
    d.runSync('DELETE FROM entries WHERE id = ?', [id]);
  });
  scrub();
}

/** Belt and braces: if the file was ever left in write-ahead mode (an older build), empty that log too. */
function scrub() {
  D().execSync('PRAGMA wal_checkpoint(TRUNCATE);');
}

/** Removes an entry that was opened and never written in. */
export function dropIfEmpty(id: string) {
  const e = getEntry(id);
  if (e && !e.text && !e.edits) deleteEntry(id);
}
