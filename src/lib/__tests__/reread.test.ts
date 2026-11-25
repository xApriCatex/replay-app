/* eslint-disable @typescript-eslint/no-require-imports -- Node's own SQLite stands in for the phone's */
// The outside re-read of the 2026-11-24 fixes (Codex, round 2): each test here failed on the first round's code.
import { graphemes, Recorder } from '../edits';
import { readHistory } from '../history';
import {
  createEntry, deleteEverything, enc, forgetAllHistory, getEntry, isBlank, listEntries, loadEdits, openDb, recordEdit,
} from '../journal';
import { Writer } from '../writer';
import { nodeDb, tempFile } from '../../testing/nodeDb';

const { DatabaseSync } = require('node:sqlite');

const E = '';

describe('1: a journal written before text was escaped reads back exactly', () => {
  /** The journal file as the build before the escaping wrote it: plain text, no lastWall, version 0. */
  function oldJournal(text: string, rm: string, ins: string) {
    const f = tempFile();
    const d = new DatabaseSync(f);
    d.exec(`
      CREATE TABLE entries (id TEXT PRIMARY KEY, created INTEGER NOT NULL, updated INTEGER NOT NULL, text TEXT NOT NULL,
        history INTEGER NOT NULL, base TEXT NOT NULL DEFAULT '', edits INTEGER NOT NULL DEFAULT 0, lastT REAL NOT NULL DEFAULT 0);
      CREATE TABLE edits (entry TEXT NOT NULL, seq INTEGER NOT NULL, t REAL NOT NULL, at INTEGER NOT NULL, rm TEXT NOT NULL,
        ins TEXT NOT NULL, PRIMARY KEY (entry, seq));
      CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    d.prepare('INSERT INTO entries VALUES (?, 1, 1, ?, 1, ?, 2, 2)').run('old', text, '');
    d.prepare('INSERT INTO edits VALUES (?, 0, 1, 0, ?, ?)').run('old', '', ins + rm);
    d.prepare('INSERT INTO edits VALUES (?, 1, 2, ?, ?, ?)').run('old', ins.length, rm, '');
    d.close();
    return f;
  }
  test('an escape mark the writer typed (in text, history and preview) is kept, and opening again changes nothing', () => {
    const typed = `x${E}y`;
    const f = oldJournal(typed, `${E}`, typed);
    for (let i = 0; i < 2; i++) {
      const db = nodeDb(f);
      openDb(db);
      expect(getEntry('old')!.text).toBe(typed);
      expect(loadEdits('old').map(e => [e.rm, e.ins])).toEqual([['', typed + `${E}`], [`${E}`, '']]);
      expect(listEntries()[0].first).toBe(typed);
      db.close();
    }
  });
  test('an older journal gets the new column and takes new edits', () => {
    const db = nodeDb(oldJournal('ab', 'b', 'a'));
    openDb(db);
    expect(getEntry('old')!.lastWall).toBe(0);
    recordEdit('old', { t: 5, at: 2, rm: '', ins: 'c' }, 'abc');
    expect(getEntry('old')!.text).toBe('abc');
    db.close();
  });
});

test('3: a failed clean-up after Delete everything or Forget all is not a failed save', () => {
  const db = nodeDb(tempFile());
  openDb(db);
  const run = db.execSync.bind(db);
  db.execSync = (sql: string) => { if (/wal_checkpoint/.test(sql)) throw new Error('database is locked'); run(sql); };
  const id = createEntry(true);
  recordEdit(id, { t: 1, at: 0, rm: '', ins: 'a' }, 'a');
  expect(() => forgetAllHistory()).not.toThrow();
  expect(() => deleteEverything()).not.toThrow();
  expect(listEntries()).toEqual([]);
  db.close();
});

test('4: a second sitting after the clock was set back keeps the real time away', () => {
  // First sitting: the clock had gone back an hour, so its edits were moved an hour forward; its last one was at the
  // phone's 1 000, stored at 3 601 000. A minute later (the phone's 61 000) the entry is opened again.
  const r = new Recorder('x', 3_601_000, () => 61_000, 1_000);
  const e = r.change('xy')!;
  expect(e.t).toBe(3_661_000);
  expect(r.wallOf(e)).toBe(61_000);
});

test('4: "last changed" is the phone clock, not the moved edit time', () => {
  const db = nodeDb(tempFile());
  openDb(db);
  const id = createEntry(true, 1);
  recordEdit(id, { t: 3_661_000, at: 0, rm: '', ins: 'a' }, 'a', 61_000);
  expect(getEntry(id)).toMatchObject({ updated: 61_000, lastT: 3_661_000, lastWall: 61_000 });
  db.close();
});

test('2: changes dropped with "Leave without saving" are never saved later', () => {
  const saved: string[] = [];
  let broken = true;
  const w = new Writer(new Recorder('', -Infinity, () => 1), (_e, t) => { if (broken) throw new Error('full'); saved.push(t); },
    undefined, () => 1);
  w.change('lost');
  w.discard();
  broken = false;
  w.flush();
  expect(saved).toEqual([]);
  expect(w.unsaved).toBe(0);
  expect(w.made).toBe(1);
});

test('8: a history with rows missing is damaged, even when what is left rebuilds the text', () => {
  const db = nodeDb(tempFile());
  openDb(db);
  const id = createEntry(true);
  const r = new Recorder('', -Infinity, (() => { let t = 0; return () => (t += 100); })());
  for (const s of ['a', 'ab', 'a']) recordEdit(id, r.change(s)!, s);
  db.runSync('DELETE FROM edits WHERE entry = ? AND seq > 0', [id]);
  expect(readHistory(id).kind).toBe('damaged');
  db.close();
});

describe('10: the list preview', () => {
  test('keeps an escape mark the writer typed at its end', () => {
    const db = nodeDb(tempFile());
    openDb(db);
    const id = createEntry(false);
    recordEdit(id, { t: 1, at: 0, rm: '', ins: `ab${E}` }, `ab${E}`);
    expect(listEntries()[0].first).toBe(`ab${E}`);
    expect(isBlank(getEntry(id)!)).toBe(false);
    db.close();
  });
  test('drops only the half of an escape cut at the preview length', () => {
    const db = nodeDb(tempFile());
    openDb(db);
    const id = createEntry(false);
    const text = `${'a'.repeat(199)}\0z`;
    expect(enc(text).length).toBe(202);
    recordEdit(id, { t: 1, at: 0, rm: '', ins: text }, text);
    expect(listEntries()[0].first).toBe('a'.repeat(199));
    db.close();
  });
});

describe('9 and 11: counting visible characters', () => {
  test('a Hindi letter with its vowel sign is one', () => {
    expect(graphemes('कि')).toBe(1);
    expect(graphemes('नमस्ते')).toBeLessThan(6);
  });
  test('a paste of 20 000 flags is counted quickly and right', () => {
    const flags = '🇬🇧'.repeat(20_000);
    const t0 = performance.now();
    expect(graphemes(flags)).toBe(20_000);
    expect(performance.now() - t0).toBeLessThan(1_000);
  });
  test('the one-pass count agrees with the rules it replaced', () => {
    for (const s of ['', 'a', 'é', 'é', '👍🏽', '👨‍👩‍👧', '🇬🇧🇫', 'a🇬🇧b🇫🇷🇩', '\uD800x', 'x\uDC00']) {
      expect([s, graphemes(s)]).toEqual([s, [...new Intl.Segmenter().segment(s)].length]);
    }
  });
});
