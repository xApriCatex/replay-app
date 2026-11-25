// Between the text box and the journal. Every change the keyboard reports becomes one edit and is saved straight
// away, in order. If a save fails (the phone is full, the file is busy), that edit and every later one wait in order
// and are saved by the next attempt, so a stored history never has a hole in it and always rebuilds the saved text.
//
// Where a change happened comes from the cursor the text box sends with the change itself: React Native's text change
// event carries the new text and the selection, both read from the text box at that moment (iOS
// RCTTextInputComponentView `_textInputMetrics`, Android ReactTextChangedEvent). That cursor is what tells apart
// deleting forward and backward over the same letter, or typing into a run of repeated letters. Only if a change ever
// arrives without one is its place worked out from the last cursor the text box reported, as a key pressed there.
import { type Edit, Recorder, steadyNow } from './edits';

export type Sel = { start: number; end: number };

export class Writer {
  private cursor: Sel;
  private pending: { e: Edit; text: string; wall: number }[] = [];
  private madeCount = 0;

  constructor(private rec: Recorder, private save: (e: Edit, text: string, wall: number) => void, sel?: Sel,
    private clock: () => number = steadyNow) {
    const at = rec.text.length;
    this.cursor = sel ?? { start: at, end: at };
  }

  /** The cursor or selection, as the text box reports it (a tap, a drag, or the cursor after a change). */
  select(sel: Sel) {
    this.cursor = sel;
  }

  /**
   * The whole new text and the cursor right after the change, as the text box reports them together. Saves it at
   * once; returns the error if a save failed (the edit is kept and saved by the next attempt).
   */
  change(next: string, sel?: Sel): unknown {
    const prev = this.rec.text;
    const caret = sel ? sel.end : this.cursor.end + next.length - prev.length; // a key pressed at the cursor
    const e = this.rec.change(next, caret, this.clock());
    if (e) { this.pending.push({ e, text: next, wall: this.rec.wallOf(e) }); this.madeCount++; }
    this.cursor = sel ?? { start: caret, end: caret };
    return this.flush();
  }

  /** Saves waiting edits in order, stopping at the first that fails (it is tried again next time). */
  flush(): unknown {
    while (this.pending.length) {
      const p = this.pending[0];
      try {
        this.save(p.e, p.text, p.wall);
      } catch (err) {
        return err;
      }
      this.pending.shift();
    }
    return null;
  }

  /**
   * Drops the changes that could not be saved, when the user chose to leave without them: nothing saves them later
   * (Codex re-read 2026-11-24, 2: "Leave without saving" still saved them as the screen closed).
   */
  discard() {
    this.pending = [];
  }

  /** How many changes were made on screen since the editor opened (saved or not). */
  get made() {
    return this.madeCount;
  }

  /** Changes made on screen that are not in the journal yet. */
  get unsaved() {
    return this.pending.length;
  }
}
