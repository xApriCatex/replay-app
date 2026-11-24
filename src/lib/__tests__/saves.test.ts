/// <reference types="node" />
// QA sweep 2026-11-24 (B04, B05): a change to the journal made from a screen that is not inside attempt() crashed the
// app or left it half-done when the phone refused the write. Every call from a screen to a journal write goes through
// attempt() (which says "Couldn't save" and leaves the screen as it was), or carries a "save-checked:" note on the same
// line saying where its failure is handled instead.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const WRITES = ['setSetting', 'createEntry', 'forgetHistory', 'forgetAllHistory', 'deleteEntry', 'deleteEverything',
  'startHistory', 'recordEdit', 'dropIfEmpty'];
const root = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === '__tests__' ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

/** Lines in the screens that call a journal write without attempt() and without a save-checked note. */
export function unguarded(source: string): string[] {
  const call = new RegExp(`\\b(${WRITES.join('|')})\\b`);
  return source.split('\n').filter(l => !/^\s*(import|export|\/\/|\*)/.test(l) && !/^\s*}\s*from\s/.test(l)
    && call.test(l) && !l.includes('attempt(') && !l.includes('save-checked:'));
}

test('the scan catches a bare write and passes a guarded one', () => {
  expect(unguarded("  const pick = () => { setSetting('a', 'b'); router.replace('/'); };")).toHaveLength(1);
  expect(unguarded("  if (attempt(() => setSetting('a', 'b'))) router.replace('/');")).toHaveLength(0);
  expect(unguarded('  if (attempt(deleteEverything)) router.dismissAll();')).toHaveLength(0);
  expect(unguarded("import { setSetting } from '@/lib/journal';")).toHaveLength(0);
});

test.each([...files(join(root, 'app')), ...files(join(root, 'components'))].map(f => [f.slice(root.length + 1), f]))(
  '%s: every journal write is inside attempt() or says where its failure is handled', (_name, f) => {
    expect(unguarded(readFileSync(f, 'utf8'))).toEqual([]);
  });
