// Between the text box and the journal. Every change the keyboard reports becomes one edit, and edits are saved in
// order. If a save fails (the phone is full, the file is busy), that edit and every later one wait in order and are
// saved by the next attempt, so a stored history never has a hole in it and always rebuilds the saved text.
//
// The text box reports the new text and the new cursor as two separate events, in either order. Each change keeps
// the moment it arrived (so replay keeps its true pace even when several are saved together) and the cursor report
// that arrived within a moment of it, before or after; that post-change cursor is the clue to where the change was
// (deleting forward and backward over the same letter look identical). A change with no cursor report of its own is
// worked out from where the cursor was: a deletion that did not move the cursor was a forward delete.
import { type Edit, Recorder, steadyNow } from './edits';

/** How close a cursor report must be to a change to count as the cursor after that change. */
export const SAME_CHANGE_MS = 50;

export type Sel = { start: number; end: number };
type Change = { next: string; at: number; sel?: Sel; guess: number };

export class Writer {
  private queued: Change[] = [];
  private pending: { e: Edit; text: string }[] = [];
  /** Where the cursor is, as far as is known now. */
  private cursor: Sel;
  /** A cursor report not yet matched to a change: it may belong to the change that is about to arrive. */
  private loose?: { sel: Sel; at: number };

  constructor(private rec: Recorder, private save: (e: Edit, text: string) => void, sel?: Sel,
    private clock: () => number = steadyNow) {
    this.cursor = sel ?? { start: rec.text.length, end: rec.text.length };
  }

  /** The cursor or selection, as the text box reports it. */
  select(sel: Sel) {
    const now = this.clock();
    const last = this.queued[this.queued.length - 1];
    if (last && !last.sel && now - last.at <= SAME_CHANGE_MS) last.sel = sel;
    else this.loose = { sel, at: now };
    this.cursor = sel;
  }

  /** The whole new text, as the text box reports it. */
  change(next: string) {
    const at = this.clock();
    const prev = this.queued.length ? this.queued[this.queued.length - 1].next : this.rec.text;
    const delta = next.length - prev.length;
    const { start, end } = this.cursor;
    // With no report of its own: typing or pasting moves the cursor on by what was added; a deletion that did not
    // move the cursor (no report would come) removed what was after it.
    const guess = delta < 0 && start === end ? start : end + delta;
    const c: Change = { next, at, guess };
    if (this.loose && at - this.loose.at <= SAME_CHANGE_MS) c.sel = this.loose.sel;
    this.loose = undefined;
    this.queued.push(c);
    this.cursor = c.sel ?? { start: guess, end: guess };
  }

  /**
   * Turns queued changes into edits and saves everything not yet saved; returns the error if a save failed. A change
   * still waiting for its cursor report is left queued unless `all` is set (leaving the screen, turning history on
   * or off).
   */
  commit(all = false): unknown {
    const now = this.clock();
    while (this.queued.length) {
      const c = this.queued[0];
      if (!all && !c.sel && now - c.at <= SAME_CHANGE_MS) break;
      this.queued.shift();
      const e = this.rec.change(c.next, c.sel ? c.sel.end : c.guess, c.at);
      if (e) this.pending.push({ e, text: c.next });
    }
    return this.flush();
  }

  /** Saves waiting edits in order, stopping at the first that fails (it is tried again next time). */
  flush(): unknown {
    while (this.pending.length) {
      const p = this.pending[0];
      try {
        this.save(p.e, p.text);
      } catch (err) {
        return err;
      }
      this.pending.shift();
    }
    return null;
  }

  /** Changes made on screen that are not in the journal yet. */
  get unsaved() {
    return this.pending.length + this.queued.length;
  }

  /** Edits made but not yet written (a save failed); they need another attempt. */
  get failed() {
    return this.pending.length;
  }
}
