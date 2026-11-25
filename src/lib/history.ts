// Reading one entry and its writing history back, for the entry page and the replay. A read that fails is never
// taken for "nothing there": the screen says it could not be read and offers Try again, and nothing is changed
// (QA sweep 2026-11-24, B07: a refused read said "This entry has no writing history").
import { type Entry, getEntry, loadEdits } from './journal';
import { Timeline } from './replay';

export type HistoryRead =
  /** The entry is not in the journal. */
  | { kind: 'missing' }
  /** Reading failed (the file was busy or locked); the entry is given when it was read before the failure. */
  | { kind: 'unreadable'; entry?: Entry; error: unknown }
  /** The entry keeps no writing history. */
  | { kind: 'none'; entry: Entry }
  /** The history was read but does not rebuild the saved text. */
  | { kind: 'damaged'; entry: Entry }
  | { kind: 'ok'; entry: Entry; tl: Timeline };

export function readHistory(id: string): HistoryRead {
  let entry: Entry | undefined;
  try {
    entry = getEntry(id);
  } catch (error) {
    return { kind: 'unreadable', error };
  }
  if (!entry) return { kind: 'missing' };
  if (!entry.history || !entry.edits) return { kind: 'none', entry };
  let edits;
  try {
    edits = loadEdits(id);
  } catch (error) {
    return { kind: 'unreadable', entry, error };
  }
  // Every stored edit must be there: rows missing from the history would otherwise open as a short or empty replay
  // when what is left still happens to rebuild the text (Codex re-read 2026-11-24, 8).
  if (edits.length !== entry.edits) return { kind: 'damaged', entry };
  try {
    return { kind: 'ok', entry, tl: new Timeline(entry.base, edits, entry.text) };
  } catch {
    return { kind: 'damaged', entry };
  }
}
