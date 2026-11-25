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
  /** The phone's clock when the last edit was made (0 when not known: older journals). lastT - lastWall is how far the
   * entry's times were moved forward after the clock was set back (see Recorder). */
  lastWall: number;
};

let db: Db | undefined;

/**
 * Opens the journal on this file. If the file cannot be read (damaged, locked, unreadable), this throws and the journal
 * stays closed: nothing is written to the file and no screen reads a half-open journal (QA sweep 2026-11-24, B03).
 */
export function openDb(d: Db) {
  db = undefined;
  d.execSync('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON;');
  // Creating the tables and bringing an older journal up to date is one transaction: if any step fails, the file is
  // left exactly as it was (Codex re-read 2026-11-24, 6).
  d.withTransactionSync(() => {
    d.execSync(`
      CREATE TABLE IF NOT EXISTS entries (
        id TEXT PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL, text TEXT NOT NULL,
        history INTEGER NOT NULL, base TEXT NOT NULL DEFAULT '', edits INTEGER NOT NULL DEFAULT 0, lastT REAL NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS edits (
        entry TEXT NOT NULL, seq INTEGER NOT NULL, t REAL NOT NULL, at INTEGER NOT NULL, rm TEXT NOT NULL, ins TEXT NOT NULL,
        PRIMARY KEY (entry, seq));
      CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    `);
    const version = d.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
    if (version < 1) {
      // Version 1 stores text escaped (see enc). Text written before it is plain: any escape mark already in it is
      // escaped now, so it reads back exactly as written (Codex re-read 2026-11-24, 1: it was read as an escape).
      const e = "replace(%s, char(57344), char(57344, 57345))";
      d.execSync(`
        UPDATE entries SET text = ${e.replace('%s', 'text')}, base = ${e.replace('%s', 'base')}
          WHERE instr(text, char(57344)) > 0 OR instr(base, char(57344)) > 0;
        UPDATE edits SET rm = ${e.replace('%s', 'rm')}, ins = ${e.replace('%s', 'ins')}
          WHERE instr(rm, char(57344)) > 0 OR instr(ins, char(57344)) > 0;
      `);
      // The wall-clock time of the last edit, to carry real gaps across clock changes (see Recorder).
      const cols = d.getAllSync<{ name: string }>('PRAGMA table_info(entries)').map(c => c.name);
      if (!cols.includes('lastWall')) d.execSync('ALTER TABLE entries ADD COLUMN lastWall REAL NOT NULL DEFAULT 0;');
      d.execSync('PRAGMA user_version = 1;');
    }
  });
  db = d;
  changed();
}

function D(): Db {
  if (!db) throw new Error('journal not open');
  return db;
}

// The phone's SQLite binding (expo-sqlite iOS, SQLiteBindValue/SQLiteColumnValue) passes text as a zero-terminated
// string both ways, so everything after an invisible NUL character was silently lost (QA sweep 2026-11-24, B02). Every
// piece of the writer's text is stored with NUL, and the escape character itself, escaped, so it comes back whole.
const ESC = '\uE000';
/** The writer's text as it is stored: no NUL character in it. */
export function enc(s: string): string {
  return s.includes('\0') || s.includes(ESC) ? s.replace(/\uE000/g, '\uE000\uE001').replace(/\0/g, '\uE000\uE002') : s;
}
/** The stored text back as the writer wrote it. */
export function dec(s: string): string {
  return s.includes(ESC) ? s.replace(/\uE000([\uE001\uE002])/g, (_, c: string) => (c === '\uE001' ? ESC : '\0')) : s;
}

// Screens that show a setting listen for changes, so no screen keeps an old copy of it (QA sweep 2026-11-24, B01).
const listeners = new Set<() => void>();
/** Calls fn after any setting changes (or a journal is opened); returns the call that stops listening. */
export function onSettingsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function changed() {
  for (const fn of [...listeners]) fn();
}

export function getSetting(k: string): string | undefined {
  return D().getFirstSync<{ v: string }>('SELECT v FROM settings WHERE k = ?', [k])?.v;
}
export function setSetting(k: string, v: string) {
  D().runSync('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [k, v]);
  changed();
}
export function historyMode(): HistoryMode | undefined {
  const v = getSetting('historyMode');
  return v === 'always' || v === 'never' || v === 'ask' ? v : undefined;
}

export type Summary = Pick<Entry, 'id' | 'created' | 'updated' | 'history' | 'edits'> & { first: string };
export function listEntries(): Summary[] {
  return D().getAllSync<Summary>(
    // The preview starts after any leading spaces and blank lines, so it shows the first written line (43cq).
    `SELECT id, created, updated, history, edits, substr(ltrim(text, char(32, 9, 10, 13)), 1, 200) AS first FROM entries ORDER BY created DESC`)
    // A cut through an escaped character leaves its first half at the end of the stored form; that half is dropped
    // before decoding, so a real escape-mark character the writer typed is kept (Codex re-read 2026-11-24, 10).
    .map(e => ({ ...e, first: dec(e.first.replace(/\uE000$/, '')) }));
}

export function getEntry(id: string): Entry | undefined {
  const e = D().getFirstSync<Entry>('SELECT * FROM entries WHERE id = ?', [id]);
  return e ? { ...e, text: dec(e.text), base: dec(e.base) } : undefined;
}

/**
 * True for an entry with nothing in it: no text and no writing history. Only such an entry is dropped when its editor
 * closes, and only such an entry opens straight in the editor; every other one opens on its own page, even when its
 * text was all erased, so its replay stays reachable (QA sweep 2026-11-24, B06).
 */
export function isBlank(e: Pick<Entry, 'text' | 'edits'>): boolean {
  return !e.text.trim() && !e.edits; // spaces or new lines alone are not an entry (43cq)
}

export function loadEdits(id: string): Edit[] {
  return D().getAllSync<Edit>('SELECT t, at, rm, ins FROM edits WHERE entry = ? ORDER BY seq', [id])
    .map(e => ({ ...e, rm: dec(e.rm), ins: dec(e.ins) }));
}

let counter = 0;
export function createEntry(history: boolean, now = Date.now()): string {
  const id = `${now.toString(36)}-${(counter++).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  D().runSync('INSERT INTO entries (id, created, updated, text, history, base, edits, lastT, lastWall) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)',
    [id, now, now, '', history ? 1 : 0, '']);
  return id;
}

/**
 * Stores one edit and the entry's new text together. `wall` is the phone's clock at the edit (the edit's own time may
 * have been moved forward after the clock was set back); it is what "last changed" shows.
 */
export function recordEdit(id: string, e: Edit, text: string, wall = e.t) {
  const d = D();
  d.withTransactionSync(() => {
    const row = d.getFirstSync<{ history: number; next: number }>(
      'SELECT history, (SELECT COALESCE(MAX(seq), -1) + 1 FROM edits WHERE entry = ?) AS next FROM entries WHERE id = ?', [id, id]);
    if (!row) throw new Error('entry not found');
    if (row.history) {
      // The edit's number follows the largest one stored, never the count: a count that fell behind would clash with a
      // stored edit and refuse every later save (43dg).
      d.runSync('INSERT INTO edits (entry, seq, t, at, rm, ins) VALUES (?, ?, ?, ?, ?, ?)', [id, row.next, e.t, e.at, enc(e.rm), enc(e.ins)]);
      d.runSync('UPDATE entries SET text = ?, updated = ?, edits = edits + 1, lastT = ?, lastWall = ? WHERE id = ?',
        [enc(text), Math.round(wall), e.t, wall, id]);
    } else {
      d.runSync('UPDATE entries SET text = ?, updated = ? WHERE id = ?', [enc(text), Math.round(wall), id]);
    }
  });
}

/** Keeps the text and drops every trace of how it was written. */
export function forgetHistory(id: string) {
  const d = D();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM edits WHERE entry = ?', [id]);
    d.runSync("UPDATE entries SET history = 0, base = '', edits = 0, lastT = 0, lastWall = 0 WHERE id = ?", [id]);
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

// The whole-journal actions are one transaction each: they finish for every entry or change nothing, so a failure
// part-way can never leave some entries forgotten or deleted and others not (QA sweep 2026-11-24, B05).

/** Forget all writing history: every entry keeps its text and nothing else. */
export function forgetAllHistory() {
  const d = D();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM edits');
    d.runSync("UPDATE entries SET history = 0, base = '', edits = 0, lastT = 0, lastWall = 0 WHERE history <> 0 OR edits <> 0 OR base <> ''");
  });
  scrub();
}

/** Delete everything: every entry and its history. */
export function deleteEverything() {
  const d = D();
  d.withTransactionSync(() => {
    d.runSync('DELETE FROM edits');
    d.runSync('DELETE FROM entries');
  });
  scrub();
}

/**
 * Belt and braces: if the file was ever left in write-ahead mode (an older build), empty that log too. It runs after
 * the change is saved, so if it fails the change still stands and is not reported as a failed save (Codex re-read
 * 2026-11-24, 3: a failed checkpoint after Delete everything said "Couldn't save" with every entry already gone). The
 * journal runs in rollback mode with secure delete, so there is normally no log to empty.
 */
function scrub() {
  try { D().execSync('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* the change itself is saved */ }
}

/** Removes an entry that was opened and never written in. */
export function dropIfEmpty(id: string) {
  const e = getEntry(id);
  if (e && isBlank(e)) deleteEntry(id);
}
