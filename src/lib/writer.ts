// Between the text box and the journal. Every change the keyboard reports becomes one edit, and edits are saved in
// order. If a save fails (the phone is full, the file is busy), that edit and every later one wait in order and are
// saved by the next attempt, so a stored history never has a hole in it and always rebuilds the saved text.
//
// The text box reports the new text and the new cursor as two separate events, in either order. Changes are queued
// and turned into edits by commit(), which the screen calls a moment later, once both have arrived; the cursor is
// then a true clue to where the change was (deleting forward and backward over the same letter look identical).
// A cursor report counts as belonging to a change only if it came within a moment of it; an older one is where the
// cursor was before, and the change is worked out from that.
import { type Edit, Recorder } from './edits';

const SAME_CHANGE_MS = 50;

export type Sel = { start: number; end: number };

export class Writer {
  private queued: string[] = [];
  private pending: { e: Edit; text: string }[] = [];
  private sel: Sel;
  private selAt = -Infinity;
  private changeAt = -Infinity;

  constructor(private rec: Recorder, private save: (e: Edit, text: string) => void, sel?: Sel,
    private clock: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())) {
    this.sel = sel ?? { start: rec.text.length, end: rec.text.length };
  }

  /** The cursor or selection, as the text box reports it. */
  select(sel: Sel) {
    this.sel = sel;
    this.selAt = this.clock();
  }

  /** The whole new text, as the text box reports it. Nothing is worked out until commit(). */
  change(next: string) {
    if (!this.queued.length) this.changeAt = this.clock();
    this.queued.push(next);
  }

  /** Turns the queued changes into edits and saves everything not yet saved. Returns the error if a save failed. */
  commit(): unknown {
    const q = this.queued;
    this.queued = [];
    q.forEach((next, i) => {
      let caret: number | undefined;
      if (i === q.length - 1) {
        // The cursor after the change if it has arrived; otherwise worked out from where it was before.
        const fresh = this.selAt >= this.changeAt - SAME_CHANGE_MS;
        caret = fresh ? this.sel.end : this.sel.end + (next.length - this.rec.text.length);
      }
      const e = this.rec.change(next, caret);
      if (e) this.pending.push({ e, text: next });
    });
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
}
