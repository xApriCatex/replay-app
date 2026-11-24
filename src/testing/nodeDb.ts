/* eslint-disable @typescript-eslint/no-require-imports -- Node's own SQLite stands in for the phone's */
// Test helper (not a test): a journal file on disk through Node's own SQLite, in the shape expo-sqlite gives the app.
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import type { Db } from '../lib/journal';

const { DatabaseSync } = require('node:sqlite');

export type TestDb = Db & { close(): void; raw: { exec(sql: string): void } };

export function nodeDb(file: string): TestDb {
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
    raw: d,
  };
}

const dir = mkdtempSync(join(tmpdir(), 'replay-t-'));
let n = 0;
export const tempFile = () => join(dir, `j${n++}.db`);
