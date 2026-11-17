// Between the text box and the journal. Every change the keyboard reports becomes one edit, and edits are saved in
// order. If a save fails (the phone is full, the file is busy), that edit and every later one wait in order and are
// saved by the next attempt, so a stored history never has a hole in it and always rebuilds the saved text.
//
// The text box reports the new text and the new cursor as two separate events, in either order, and a cursor move
// (a tap) looks the same as the cursor report of a change. Events are kept with the moment they arrived and matched
// once typing pauses: every way of pairing cursor reports with nearby changes is tried, and the one that fits best
// wins. A pairing fits when the reported cursor is where that change would leave it, given the text before and after
// and where the cursor was before; a report that fits no change is a cursor move. The matched cursor is the clue to
// where the change was (deleting forward and backward over the same letter look identical); a change left with no
// report is worked out from where the cursor was, and a deletion that did not move the cursor was a forward delete.
// Each edit keeps the moment its change arrived, so replay keeps its true pace even when several are saved together.
import { type Edit, Recorder, steadyNow } from './edits';

/** How close a cursor report must be to a change to be its cursor; also how long typing must pause before matching. */
export const SAME_CHANGE_MS = 50;
/** Events waiting longer than this are matched even if typing has not paused. */
const MAX_WAIT_MS = 1000;
/** Beyond this many cursor reports in one batch, each is matched to its nearest fitting change instead of trying all. */
const MAX_SEARCH = 8;

export type Sel = { start: number; end: number };
type Ev = { kind: 'sel'; sel: Sel; at: number } | { kind: 'text'; next: string; at: number };

/** A report is a possible cursor for the change before it (text first) or after it (cursor first), or a move. */
type Role = { kind: 'move' } | { kind: 'post'; change: number };

type Plan = { cost: number; paired: number; dist: number; carets: number[]; cursor: Sel };

/** True if a cursor at `c` after the change could be right at the end of what changed. */
function fitsText(prev: string, next: string, c: number): boolean {
  if (c < 0 || c > next.length) return false;
  const after = next.slice(c);
  return after.length <= prev.length && prev.endsWith(after);
}

/** Where the cursor would be after the change from `before`: typing over or deleting a selection, or a key at a cursor. */
function expected(before: Sel, d: number): number[] {
  const out = [before.end + d];
  if (d < 0 && before.start === before.end) out.push(before.start); // forward delete
  return out;
}

export class Writer {
  private events: Ev[] = [];
  private pending: { e: Edit; text: string }[] = [];
  /** Where the cursor was after the last matched batch. */
  private cursor: Sel;

  constructor(private rec: Recorder, private save: (e: Edit, text: string) => void, sel?: Sel,
    private clock: () => number = steadyNow) {
    this.cursor = sel ?? { start: rec.text.length, end: rec.text.length };
  }

  /** The cursor or selection, as the text box reports it. */
  select(sel: Sel) {
    this.events.push({ kind: 'sel', sel, at: this.clock() });
  }

  /** The whole new text, as the text box reports it. */
  change(next: string) {
    this.events.push({ kind: 'text', next, at: this.clock() });
  }

  /**
   * Matches waiting events, turns the changes into edits and saves everything not yet saved; returns the error if a
   * save failed. Matching waits until typing has paused for a moment, unless `all` is set (leaving the screen,
   * turning history on or off).
   */
  commit(all = false): unknown {
    const ev = this.events;
    if (ev.length) {
      const now = this.clock();
      const quiet = now - ev[ev.length - 1].at > SAME_CHANGE_MS;
      if (all || quiet || now - ev[0].at > MAX_WAIT_MS) {
        this.events = [];
        this.match(ev);
      }
    }
    return this.flush();
  }

  /**
   * A report can only belong to a change within SAME_CHANGE_MS of it, so the events split into bursts wherever they are
   * further apart than that, and each burst is matched on its own, in order, starting from where the last one left the
   * cursor. That keeps the search small however long the batch is.
   */
  private match(ev: Ev[]) {
    let start = 0;
    for (let i = 1; i <= ev.length; i++) {
      if (i === ev.length || ev[i].at - ev[i - 1].at > SAME_CHANGE_MS) { this.matchBurst(ev.slice(start, i)); start = i; }
    }
  }

  private matchBurst(ev: Ev[]) {
    const changes = ev.flatMap((e, i) => (e.kind === 'text' ? [i] : []));
    if (!changes.length) {
      const last = [...ev].reverse().find(e => e.kind === 'sel');
      if (last?.kind === 'sel') this.cursor = last.sel;
      return;
    }
    // For each report, the roles it could have.
    const sels = ev.flatMap((e, i) => (e.kind === 'sel' ? [i] : []));
    const options = sels.map(i => {
      const opts: Role[] = [{ kind: 'move' }];
      const before = changes.filter(c => c < i).pop();
      const after = changes.find(c => c > i);
      for (const c of [before, after]) {
        if (c !== undefined && Math.abs(ev[c].at - ev[i].at) <= SAME_CHANGE_MS) opts.push({ kind: 'post', change: c });
      }
      return opts;
    });

    let best: Plan | null = null;
    const consider = (roles: Role[]) => {
      const p = this.score(ev, sels, roles);
      // Equal fit: the pairing that gives more changes their own report wins (a backspace with its report, not a
      // forward delete followed by a tap), then the one whose reports sit closest to their changes.
      if (p && (!best || p.cost < best.cost || (p.cost === best.cost && (p.paired > best.paired
        || (p.paired === best.paired && p.dist < best.dist))))) best = p;
    };
    if (sels.length <= MAX_SEARCH) {
      const roles: Role[] = [];
      const walk = (k: number) => {
        if (k === sels.length) { consider(roles); return; }
        for (const r of options[k]) { roles[k] = r; walk(k + 1); }
      };
      walk(0);
    } else {
      // Too many to try every pairing: the closest report-and-change pairs are joined first, each report and each
      // change once; the reports left over are moves.
      const roles: Role[] = sels.map(() => ({ kind: 'move' }));
      const pairs = options.flatMap((o, k) => o.flatMap(r => (r.kind === 'post' ? [{ k, r, gap: Math.abs(ev[r.change].at - ev[sels[k]].at) }] : [])));
      const taken = new Set<number>();
      for (const { k, r } of pairs.sort((a, b) => a.gap - b.gap)) {
        if (roles[k].kind === 'post' || taken.has(r.change)) continue;
        roles[k] = r;
        taken.add(r.change);
      }
      consider(roles);
    }
    const plan = best as Plan | null;
    let k = 0;
    for (const i of changes) {
      const e = ev[i];
      if (e.kind !== 'text') continue;
      const ed = this.rec.change(e.next, plan?.carets[k++], e.at);
      if (ed) this.pending.push({ e: ed, text: e.next });
    }
    if (plan) this.cursor = plan.cursor;
  }

  /** Plays the events through with the given roles; null if a change got two reports. Lower cost fits better. */
  private score(ev: Ev[], sels: number[], roles: Role[]): Plan | null {
    const post = new Map<number, number>(); // change index -> report index
    for (let k = 0; k < sels.length; k++) {
      const r = roles[k];
      if (r.kind !== 'post') continue;
      if (post.has(r.change)) return null;
      post.set(r.change, sels[k]);
    }
    let cursor = this.cursor;
    let text = this.rec.text;
    let cost = 0;
    let dist = 0;
    const carets: number[] = [];
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.kind === 'sel') {
        if (roles[sels.indexOf(i)].kind === 'move') cursor = e.sel;
        continue;
      }
      const d = e.next.length - text.length;
      const want = expected(cursor, d);
      const r = post.get(i);
      let caret: number;
      if (r !== undefined) {
        const rep = ev[r] as Extract<Ev, { kind: 'sel' }>;
        caret = rep.sel.end;
        if (!fitsText(text, e.next, caret)) cost += 10; // the cursor cannot be there after this change
        else if (!want.includes(caret)) cost += 1; // not where this change would leave the cursor
        dist += Math.abs(rep.at - e.at);
        cursor = rep.sel;
      } else {
        // No report: typing always moves the cursor, so a missing report is unlikely; a forward delete sends none.
        caret = want[want.length - 1];
        if (d >= 0) cost += 1;
        cursor = { start: caret, end: caret };
      }
      carets.push(caret);
      text = e.next;
    }
    return { cost, paired: post.size, dist, carets, cursor };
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
    return this.pending.length + this.events.filter(e => e.kind === 'text').length;
  }
}
