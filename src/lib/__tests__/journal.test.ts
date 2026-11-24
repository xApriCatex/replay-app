/* eslint-disable @typescript-eslint/no-require-imports -- Node's own SQLite stands in for the phone's */
import { mkdtempSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { Recorder } from '../edits';
import {
  createEntry, type Db, deleteEntry, dropIfEmpty, forgetHistory, getEntry, historyMode, listEntries, loadEdits, recordEdit,
  setSetting, startHistory, openDb,
} from '../journal';
import { Timeline } from '../replay';

const { DatabaseSync } = require('node:sqlite');

function nodeDb(file: string): Db & { close(): void } {
  const d = new DatabaseSync(file);
  const p = (x?: (string | number | null)[]) => x ?? [];
  return {
    execSync: sql => d.exec(sql),
    runSync: (sql, x) => d.prepare(sql).run(...p(x)),
    getAllSync: (sql, x) => d.prepare(sql).all(...p(x)),
    getFirstSync: (sql, x) => d.prepare(sql).get(...p(x)) ?? null,
    withTransactionSync: fn => {
      d.exec('BEGIN');
      try { fn(); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; }
    },
    close: () => d.close(),
  };
}

const dir = mkdtempSync(join(tmpdir(), 'replay-'));
let n = 0;
const fresh = () => { const f = join(dir, `j${n++}.db`); const d = nodeDb(f); openDb(d); return { d, f }; };

/** Types text one character at a time through the recorder, storing every edit as the screen does. */
function type(id: string, r: Recorder, s: string) {
  for (const ch of s) { const next = r.text + ch; const e = r.change(next); if (e) recordEdit(id, e, next); }
}
function backspace(id: string, r: Recorder, k: number) {
  for (let i = 0; i < k; i++) { const next = r.text.slice(0, -1); const e = r.change(next); if (e) recordEdit(id, e, next); }
}

test('every edit is stored with the text and rebuilds it after reopening', () => {
  const { d, f } = fresh();
  const id = createEntry(true);
  const r = new Recorder('');
  type(id, r, 'Today I felt sad');
  backspace(id, r, 3);
  type(id, r, 'calm.');
  d.close();
  openDb(nodeDb(f)); // the app was killed and opened again
  const e = getEntry(id)!;
  expect(e.text).toBe('Today I felt calm.');
  expect(e.edits).toBe(16 + 3 + 5);
  const tl = new Timeline(e.base, loadEdits(id), e.text);
  expect(tl.final).toBe(e.text);
  // carrying on after reopening keeps the order
  const r2 = new Recorder(e.text, e.lastT);
  type(id, r2, ' Then');
  const all = loadEdits(id);
  expect(all.every((x, i) => i === 0 || x.t > all[i - 1].t)).toBe(true);
  expect(new Timeline('', all, getEntry(id)!.text).final).toBe('Today I felt calm. Then');
});

test('with history off only the finished text is stored', () => {
  fresh();
  const id = createEntry(false);
  const r = new Recorder('');
  type(id, r, 'private');
  expect(getEntry(id)).toMatchObject({ text: 'private', edits: 0, history: 0 });
  expect(loadEdits(id)).toEqual([]);
});

test('forget keeps the text and leaves no deleted words in the files on disk', () => {
  const { d, f } = fresh();
  const id = createEntry(true);
  const r = new Recorder('');
  type(id, r, 'I am ');
  // Pasted in and cut out whole, so the deleted word sits in the history in one piece and can be searched for.
  const paste = (next: string) => { const e = r.change(next); if (e) recordEdit(id, e, next); };
  paste('I am zanzibarquux');
  paste('I am ');
  type(id, r, 'fine');
  const onDisk = () => readdirSync(dir).filter(x => x.startsWith(f.split(/[\\/]/).pop()!))
    .map(x => readFileSync(join(dir, x)).toString('latin1')).join('');
  expect(onDisk()).toContain('zanzibar');
  forgetHistory(id);
  expect(getEntry(id)).toMatchObject({ text: 'I am fine', history: 0, edits: 0 });
  expect(loadEdits(id)).toEqual([]);
  expect(onDisk()).not.toContain('zanzibar');
  expect(onDisk()).not.toContain('quux');
  d.close();
});

test('a text-only entry leaves no deleted words in the files on disk, even while the app is open', () => {
  const { f } = fresh();
  const id = createEntry(false);
  const r = new Recorder('');
  type(id, r, 'I am zanzibarquux');
  backspace(id, r, 'zanzibarquux'.length);
  type(id, r, 'fine');
  const onDisk = () => readdirSync(dir).filter(x => x.startsWith(f.split(/[\\/]/).pop()!))
    .map(x => readFileSync(join(dir, x)).toString('latin1')).join('');
  expect(getEntry(id)).toMatchObject({ text: 'I am fine', history: 0, edits: 0 });
  expect(onDisk()).toContain('I am fine');
  expect(onDisk()).not.toContain('zanzibar');
  expect(onDisk()).not.toContain('quux');
});

test('history can start part-way, from the text as it is', () => {
  fresh();
  const id = createEntry(false);
  const r = new Recorder('');
  type(id, r, 'Before. ');
  startHistory(id);
  type(id, r, 'After');
  const e = getEntry(id)!;
  expect(e.base).toBe('Before. ');
  expect(new Timeline(e.base, loadEdits(id), e.text).textAt(0)).toBe('Before. ');
});

test('deleting an entry removes it and its history; an untouched new entry is dropped', () => {
  fresh();
  const a = createEntry(true);
  type(a, new Recorder(''), 'hello');
  const b = createEntry(true);
  dropIfEmpty(b);
  expect(listEntries().map(x => x.id)).toEqual([a]);
  deleteEntry(a);
  expect(listEntries()).toEqual([]);
  expect(loadEdits(a)).toEqual([]);
});

test('settings', () => {
  fresh();
  expect(historyMode()).toBeUndefined();
  setSetting('historyMode', 'ask');
  expect(historyMode()).toBe('ask');
  setSetting('historyMode', 'bogus');
  expect(historyMode()).toBeUndefined();
});

// QA sweep 2026-11-24, B02: the phone's SQLite binding passes text to SQLite as a zero-terminated string and reads it
// back the same way, so everything after an invisible NUL character was lost. This stand-in does what the phone does.
function cStrings(d: Db): Db {
  const cut = (v: unknown) => (typeof v === 'string' && v.includes('\0') ? v.slice(0, v.indexOf('\0')) : v);
  const ps = (x?: (string | number | null)[]) => x?.map(cut) as (string | number | null)[] | undefined;
  const row = <T,>(r: T): T => (r && typeof r === 'object' ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cut(v)])) as T : r);
  return {
    execSync: s => d.execSync(s),
    runSync: (s, x) => d.runSync(s, ps(x)),
    getAllSync: <T,>(s: string, x?: (string | number | null)[]) => d.getAllSync<T>(s, ps(x)).map(row),
    getFirstSync: <T,>(s: string, x?: (string | number | null)[]) => row(d.getFirstSync<T>(s, ps(x))),
    withTransactionSync: fn => d.withTransactionSync(fn),
  };
}

test('B02: text with an invisible NUL character is kept whole, in the text and in its history', () => {
  const f = join(dir, `nul${n++}.db`);
  openDb(cStrings(nodeDb(f)));
  const id = createEntry(true);
  const r = new Recorder('');
  const s = 'before\u0000after';
  const e = r.change(s)!;
  recordEdit(id, e, s);
  startHistory(id);
  openDb(cStrings(nodeDb(f)));
  expect(getEntry(id)!.text).toBe(s);
  expect(loadEdits(id)[0].ins).toBe(s);
  expect(new Timeline('', loadEdits(id), getEntry(id)!.text).final).toBe(s);
  expect(listEntries()[0].first).toBe(s);
});

test('B03: a journal file that cannot be opened leaves the journal closed, not half open', () => {
  const f = join(dir, `bad${n++}.db`);
  require('fs').writeFileSync(f, 'this is not a database, and it must be left as it is');
  expect(() => openDb(nodeDb(f))).toThrow();
  expect(() => getEntry('x')).toThrow('journal not open');
  expect(readFileSync(f, 'utf8')).toBe('this is not a database, and it must be left as it is');
});
