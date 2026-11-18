// Between the text box and the journal. Every change the keyboard reports becomes one edit, and edits are saved in
// order. If a save fails (the phone is full, the file is busy), that edit and every later one wait in order and are
// saved by the next attempt, so a stored history never has a hole in it and always rebuilds the saved text.
//
// The text box reports the new text and the new cursor as two separate events, in either order, and a cursor move
// (a tap) looks the same as the cursor report of a change. The matched cursor is the clue to where a change was
// (deleting forward and backward over the same letter look identical), so every event is followed as it arrives by a
// small set of running explanations, one per way of reading the events so far (this report was the cursor of that
// change, or a tap; that change is still waiting for its report). Each explanation keeps a score: a report that fits
// where its change would leave the cursor, given the text and where the cursor was, costs nothing; one that does not
// costs a little; one where the cursor cannot be at all costs a lot. Explanations that end in the same state are
// merged, keeping the better, so the work per event stays small however long the writing goes on (the usual way of
// decoding a stream, as in Viterbi decoding). A change is saved once every explanation agrees on it, or once it is
// old enough that nothing more that could change it can arrive. Reports are taken in the order the changes came; a change left
// without a report is worked out from where the cursor was, and a deletion that did not move the cursor was a
// forward delete. Each edit keeps the moment its change arrived, so replay keeps its true pace.
import { type Edit, Recorder, steadyNow } from './edits';

/** How close a cursor report must be to a change to be its cursor; also how long a change waits for its report. */
export const SAME_CHANGE_MS = 50;
/**
 * A change this old is saved with the best explanation so far even if others still disagree: its own report and the
 * reports of the changes right after it, which can tell its place apart, have all had time to arrive.
 */
export const DECIDE_MS = 2 * SAME_CHANGE_MS;
/** Explanations kept at once; more are never needed in practice, but this caps the work if the phone floods us. */
const MAX_HYPS = 64;

export type Sel = { start: number; end: number };

/**
 * One text change not yet saved. `common` is how many letters at the end are the same before and after; `top` is the
 * furthest the cursor can be after it if letters were only added or only taken away (Infinity when letters were
 * replaced); a replacement that rewrote letters it kept can leave the cursor further on, so that is allowed but costs.
 */
type Change = { prev: string; next: string; at: number; common: number; top: number };

/** One running explanation of the events so far. */
type Hyp = {
  cursor: Sel;
  /** Changes still waiting for their cursor report, oldest first, with the moment they arrived. */
  queue: { n: number; at: number }[];
  /** Reports that came first and are waiting for their changes, oldest first. Only possible when no change is waiting. */
  pre: { sel: Sel; at: number }[];
  cost: number;
  paired: number;
  dist: number;
  /** Where each unsaved change was, by its number; missing while undecided. */
  carets: (number | undefined)[];
};

/** Where the cursor would be after the change from `before`: typing over or deleting a selection, or a key at a cursor. */
function expected(before: Sel, d: number): number[] {
  const out = [before.end + d];
  if (d < 0 && before.start === before.end) out.push(before.start); // forward delete
  return out;
}

/** Lower cost first; on a tie, more changes with their own report; then reports closest to their changes. */
function better(a: Hyp, b: Hyp): number {
  return a.cost - b.cost || b.paired - a.paired || a.dist - b.dist;
}

function clone(h: Hyp): Hyp {
  return { ...h, queue: [...h.queue], pre: [...h.pre], carets: [...h.carets] };
}

export class Writer {
  private changes: Change[] = [];
  private hyps: Hyp[];
  private pending: { e: Edit; text: string }[] = [];

  constructor(private rec: Recorder, private save: (e: Edit, text: string) => void, sel?: Sel,
    private clock: () => number = steadyNow) {
    const at = rec.text.length;
    this.hyps = [{ cursor: sel ?? { start: at, end: at }, queue: [], pre: [], cost: 0, paired: 0, dist: 0, carets: [] }];
  }

  /** The cursor or selection, as the text box reports it. */
  select(sel: Sel) {
    const t = this.clock();
    const out: Hyp[] = [];
    for (const h of this.hyps) {
      this.expire(h, t);
      // A tap (or a report whose change never comes).
      const move = clone(h);
      this.settle(move);
      move.cursor = sel;
      out.push(move);
      // The cursor of a waiting change; any older waiting change had no report.
      for (let j = 0; j < h.queue.length; j++) {
        const c = clone(h);
        for (let k = 0; k < j; k++) this.unreported(c, c.queue.shift()!.n);
        this.paired(c, c.queue.shift()!.n, sel, t);
        out.push(c);
      }
      // The cursor of a change still to come (any change still waiting had no report).
      const pre = clone(h);
      while (pre.queue.length) this.unreported(pre, pre.queue.shift()!.n);
      pre.pre.push({ sel, at: t });
      out.push(pre);
    }
    this.keep(out);
  }

  /** The whole new text, as the text box reports it. */
  change(next: string) {
    const t = this.clock();
    const prev = this.changes.length ? this.changes[this.changes.length - 1].next : this.rec.text;
    const max = Math.min(prev.length, next.length);
    let common = 0;
    while (common < max && prev[prev.length - 1 - common] === next[next.length - 1 - common]) common++;
    let head = 0;
    while (head < max && prev[head] === next[head]) head++;
    // Letters only added or only taken away: the change starts at most `head` in, so the cursor ends at most that far
    // plus what was added. Otherwise letters were replaced and only the end of the text bounds the cursor.
    const top = head + common >= max ? head + Math.max(0, next.length - prev.length) : Infinity;
    const n = this.changes.length;
    this.changes.push({ prev, next, at: t, common, top });
    const out: Hyp[] = [];
    for (const h of this.hyps) {
      this.expire(h, t);
      // The cursor of this change is one of the waiting reports; the ones before it were taps.
      for (let j = 0; j < h.pre.length; j++) {
        const c = clone(h);
        for (let k = 0; k < j; k++) c.cursor = c.pre.shift()!.sel;
        const { sel, at } = c.pre.shift()!;
        this.paired(c, n, sel, at);
        out.push(c);
      }
      // Or they were all taps, and this change waits for its own report.
      while (h.pre.length) h.cursor = h.pre.shift()!.sel;
      h.queue.push({ n, at: t });
      out.push(h);
    }
    this.keep(out);
  }

  /**
   * Saves every change that is decided, and everything not yet saved; returns the error if a save failed. `all`
   * decides everything now (leaving the screen, turning history on or off) instead of waiting for late reports.
   */
  commit(all = false): unknown {
    const now = this.clock();
    for (const h of this.hyps) {
      this.expire(h, all ? Infinity : now);
      if (all) this.settle(h);
    }
    this.keep(this.hyps);
    const best = this.hyps[0];
    // Decided: every explanation agrees, or the change is old enough, or everything is wanted now.
    let f = 0;
    while (f < this.changes.length && best.carets[f] !== undefined
      && (all || this.changes[f].at < now - DECIDE_MS || this.hyps.every(h => h.carets[f] === best.carets[f]))) f++;
    if (f) {
      // Only explanations that saw these changes the same way go on (a plain loop: an undecided change is a hole).
      this.hyps = this.hyps.filter(h => { for (let k = 0; k < f; k++) if (h.carets[k] !== best.carets[k]) return false; return true; });
      for (let k = 0; k < f; k++) {
        const ch = this.changes[k];
        const ed = this.rec.change(ch.next, best.carets[k], ch.at);
        if (ed) this.pending.push({ e: ed, text: ch.next });
      }
      this.changes = this.changes.slice(f);
      for (const h of this.hyps) {
        h.carets = h.carets.slice(f);
        h.queue = h.queue.map(q => ({ n: q.n - f, at: q.at })); // new objects: explanations share them
      }
    }
    return this.flush();
  }

  /** Changes waiting longer than a report can take had none; a report waiting as long for its change was a tap. */
  private expire(h: Hyp, t: number) {
    while (h.queue.length && h.queue[0].at < t - SAME_CHANGE_MS) this.unreported(h, h.queue.shift()!.n);
    while (h.pre.length && h.pre[0].at < t - SAME_CHANGE_MS) h.cursor = h.pre.shift()!.sel;
  }

  /** Nothing is waiting any more: waiting changes had no report, a waiting report was a tap. */
  private settle(h: Hyp) {
    while (h.queue.length) this.unreported(h, h.queue.shift()!.n);
    while (h.pre.length) h.cursor = h.pre.shift()!.sel;
  }

  /** A change with no report: typing always moves the cursor, so that is unlikely; a forward delete sends none. */
  private unreported(h: Hyp, n: number) {
    const ch = this.changes[n];
    const d = ch.next.length - ch.prev.length;
    const want = expected(h.cursor, d);
    const caret = want[want.length - 1];
    if (d >= 0) h.cost += 1;
    h.cursor = { start: caret, end: caret };
    h.carets[n] = caret;
  }

  private paired(h: Hyp, n: number, sel: Sel, at: number) {
    const ch = this.changes[n];
    const d = ch.next.length - ch.prev.length;
    const caret = sel.end;
    // The cursor can only be right after what changed: everything after it is the unchanged end of the text, and
    // everything before the change is the unchanged start.
    if (caret < 0 || caret > ch.next.length || ch.next.length - caret > ch.common) h.cost += 10;
    // Further on only if the change rewrote letters it kept (autocorrect): believable for typing where the cursor was
    // headed anyway, unusual for a deletion, and impossible anywhere else.
    else if (caret > ch.top) h.cost += !expected(h.cursor, d).includes(caret) ? 10 : d > 0 ? 0 : 1;
    else if (!expected(h.cursor, d).includes(caret)) h.cost += 1; // not where this change would leave the cursor
    h.paired += 1;
    h.dist += Math.abs(at - ch.at);
    h.cursor = sel;
    h.carets[n] = caret;
  }

  /** Merges explanations that end in the same state, keeping the better, and keeps the best few. */
  private keep(hyps: Hyp[]) {
    const best = new Map<string, Hyp>();
    for (const h of hyps) {
      const key = `${h.cursor.start},${h.cursor.end}|${h.queue.map(q => q.n).join(',')}|${h.pre.map(r => `${r.at},${r.sel.start},${r.sel.end}`).join(';')}`;
      const old = best.get(key);
      if (!old || better(h, old) < 0) best.set(key, h);
    }
    this.hyps = [...best.values()].sort(better).slice(0, MAX_HYPS);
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

  /**
   * How long until the newest change has had time for its cursor report (0 if nothing waits). Leaving the screen or
   * switching history waits this long first, so the last change is placed by its report and not by a guess.
   */
  settleIn(): number {
    const last = this.changes[this.changes.length - 1];
    return last ? Math.max(0, last.at + SAME_CHANGE_MS + 1 - this.clock()) : 0;
  }

  /** Changes made on screen that are not in the journal yet. */
  get unsaved() {
    return this.pending.length + this.changes.length;
  }
}
