// The replay of one entry: when each edit is shown, what the text looks like at any moment, which deleted words are
// still fading out, and the quiet marks (long pauses, a new sitting, a block added at once). Pure code, no screens,
// so every rule here is tested on its own.
import { apply, type Edit, graphemes } from './edits';

/** A real gap longer than this is shortened in the replay. */
export const PAUSE_LONG = 3000;
/** What a shortened pause lasts in the replay. */
export const PAUSE_SHOWN = 1500;
/** A pause at least this long gets a mark and a line on screen ("paused 4 min"). */
export const PAUSE_MARK = 10_000;
/** A gap this long starts a new sitting ("next day"). */
export const SITTING_GAP = 30 * 60_000;
/** What the break between sittings lasts in the replay. */
export const SITTING_SHOWN = 2500;
/** How long deleted text stays visible, fading, after it was taken out (replay time). */
export const GHOST_MS = 1400;
/** A block of at least this many characters added (a paste or dictation) or cut in one change is marked. */
export const BLOCK = 20;
/** Gaps longer than this do not count as active writing time. */
export const IDLE = 60_000;
/** A full copy of the text is kept every this many edits, so jumping on the slider stays quick. */
export const KEYFRAME = 200;
/** A small lead-in before the first edit. */
export const LEAD_IN = 600;

/** pause and sitting are named on screen as they play; block (a paste) and cut (a big deletion) are ticks on the slider. */
export type MarkKind = 'pause' | 'sitting' | 'block' | 'cut';
export type Mark = { i: number; kind: MarkKind; real: number; at: number };
export type Ghost = { at: number; text: string; age: number };
export type Frame = { n: number; text: string; ghosts: Ghost[]; caret: number };

export class Timeline {
  /** Replay time (at 1x, in ms) at which edit i appears. */
  readonly playT: number[];
  readonly marks: Mark[] = [];
  readonly duration: number;
  readonly realDuration: number;
  readonly activeMs: number;
  readonly sittings: number;
  private keyframes: string[] = [];
  readonly final: string;

  constructor(readonly base: string, readonly edits: readonly Edit[], expectedFinal?: string) {
    let text = base;
    const playT: number[] = [];
    let play = LEAD_IN;
    let active = 0;
    let sittings = 1;
    edits.forEach((e, i) => {
      if (i % KEYFRAME === 0) this.keyframes.push(text);
      if (i > 0) {
        const gap = Math.max(0, e.t - edits[i - 1].t);
        if (gap >= SITTING_GAP) {
          play += SITTING_SHOWN;
          sittings++;
          this.marks.push({ i, kind: 'sitting', real: gap, at: e.at });
        } else {
          play += gap <= PAUSE_LONG ? gap : PAUSE_SHOWN;
          active += Math.min(gap, IDLE);
          if (gap >= PAUSE_MARK) this.marks.push({ i, kind: 'pause', real: gap, at: e.at });
        }
      }
      playT.push(play);
      const added = graphemes(e.ins);
      const cut = graphemes(e.rm);
      if (added >= BLOCK) this.marks.push({ i, kind: 'block', real: added, at: e.at });
      if (cut >= BLOCK) this.marks.push({ i, kind: 'cut', real: cut, at: e.at });
      text = apply(text, e); // throws on a damaged history
    });
    if (expectedFinal !== undefined && text !== expectedFinal) throw new Error('history does not rebuild the saved text');
    this.final = text;
    this.playT = playT;
    // Long enough after the last edit for a final deletion to finish fading.
    this.duration = edits.length ? play + Math.max(400, GHOST_MS) : 0;
    this.realDuration = edits.length ? edits[edits.length - 1].t - edits[0].t : 0;
    this.activeMs = active;
    this.sittings = edits.length ? sittings : 0;
  }

  get length() { return this.edits.length; }

  /** The text after the first n edits. */
  textAt(n: number): string {
    n = Math.max(0, Math.min(this.edits.length, n));
    if (n === this.edits.length) return this.final;
    const k = Math.floor(n / KEYFRAME);
    let text = this.keyframes[k] ?? this.base;
    for (let i = k * KEYFRAME; i < n; i++) text = apply(text, this.edits[i]);
    return text;
  }

  /** How many edits have happened by replay time ms. */
  indexAt(ms: number): number {
    let lo = 0;
    let hi = this.playT.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.playT[mid] <= ms) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** The replay time of the moment just after edit n-1 (0 for the start). */
  timeOf(n: number): number {
    if (n <= 0) return 0;
    return this.playT[Math.min(n, this.playT.length) - 1];
  }

  /** Everything the screen shows at replay time ms, with n edits applied (n defaults to the edits due by ms). */
  frame(ms: number, n = this.indexAt(ms)): Frame {
    // Start from the earliest edit whose deleted text could still be fading at this moment.
    let j = n;
    while (j > 0 && this.playT[j - 1] >= ms - GHOST_MS) j--;
    // A run of deletions that began earlier still shows whole: walk back while the deletions keep coming.
    for (let k = 0; k < 2000 && j > 0 && j < n && this.edits[j - 1].rm && this.edits[j].rm
      && this.playT[j] - this.playT[j - 1] < GHOST_MS; k++) j--;
    let text = this.textAt(j);
    type G = { at: number; text: string; touched: number };
    let ghosts: G[] = [];
    for (let i = j; i < n; i++) {
      const e = this.edits[i];
      const when = this.playT[i];
      if (e.rm) {
        const end = e.at + e.rm.length;
        let merged: G | undefined;
        for (const g of ghosts) {
          if (!merged && g.at === end) { g.text = e.rm + g.text; g.at = e.at; g.touched = when; merged = g; } // backspacing a run
          else if (!merged && g.at === e.at) { g.text += e.rm; g.touched = when; merged = g; } // deleting forwards
          else if (g.at >= end) g.at -= e.rm.length;
          else if (g.at > e.at) g.at = e.at;
        }
        if (!merged) ghosts.push({ at: e.at, text: e.rm, touched: when });
      }
      if (e.ins) for (const g of ghosts) if (g.at >= e.at) g.at += e.ins.length; // new words go before the fading ones
      text = apply(text, e);
    }
    ghosts = ghosts.filter(g => ms - g.touched < GHOST_MS).sort((a, b) => a.at - b.at);
    const last = n > 0 ? this.edits[n - 1] : undefined;
    return {
      n,
      text,
      ghosts: ghosts.map(g => ({ at: g.at, text: g.text, age: Math.max(0, ms - g.touched) })),
      caret: last ? last.at + last.ins.length : text.length,
    };
  }

  /** The mark due on screen at replay time ms (a pause or a new sitting being shown), if any. */
  bannerAt(ms: number): Mark | undefined {
    const n = this.indexAt(ms);
    const m = this.marks.find(k => k.i === n && named(k));
    if (!m) return undefined;
    return ms >= this.timeOf(n) ? m : undefined;
  }
}

/** The marks that are named on screen as the replay reaches them (a long pause, a new sitting). */
const named = (m: Mark) => m.kind === 'pause' || m.kind === 'sitting';

/** The finished text split into pieces for drawing: plain text and the fading deleted pieces between. */
export function pieces(text: string, ghosts: Ghost[]): { s: string; ghost?: number }[] {
  const out: { s: string; ghost?: number }[] = [];
  let pos = 0;
  for (const g of ghosts) {
    const at = Math.max(pos, Math.min(text.length, g.at));
    if (at > pos) out.push({ s: text.slice(pos, at) });
    out.push({ s: g.text, ghost: g.age });
    pos = at;
  }
  if (pos < text.length || !out.length) out.push({ s: text.slice(pos) });
  return out;
}

export type ProcessMark = { pos: number; kind: 'pause' | 'rewrite'; amount: number };
/** Deleted text shorter than this does not make a rewrite mark (typos). */
export const REWRITE_MIN = 4;

/**
 * Quiet marks on the finished text: where writing resumed after a long pause, and where words were taken out.
 * A single change that swaps one word for another is left out: that is usually autocorrect, not a choice.
 */
export function processMarks(tl: Timeline): ProcessMark[] {
  const marks: ProcessMark[] = [];
  tl.edits.forEach((e, i) => {
    for (const m of marks) {
      if (e.rm) {
        const end = e.at + e.rm.length;
        if (m.pos >= end) m.pos -= e.rm.length;
        else if (m.pos > e.at) m.pos = e.at;
      }
      if (e.ins && m.pos > e.at) m.pos += e.ins.length;
    }
    const gap = i > 0 ? e.t - tl.edits[i - 1].t : 0;
    if (gap >= PAUSE_MARK) marks.push({ pos: e.at, kind: 'pause', amount: gap });
    const out = takenOut(e);
    if (out) marks.push({ pos: e.at, kind: 'rewrite', amount: out });
  });
  const merged = new Map<string, ProcessMark>();
  for (const m of marks) {
    const key = `${m.kind}:${m.pos}`;
    const had = merged.get(key);
    if (had) had.amount = m.kind === 'pause' ? Math.max(had.amount, m.amount) : had.amount + m.amount;
    else merged.set(key, { ...m });
  }
  return [...merged.values()]
    .filter(m => m.kind === 'pause' || m.amount >= REWRITE_MIN)
    .sort((a, b) => a.pos - b.pos || (a.kind < b.kind ? -1 : 1));
}

/**
 * How many visible characters an edit took out by the writer's choice: any deletion, and any replacement of more than
 * one word. A single change that swaps one word for another is usually autocorrect, so it counts 0. The one rule for
 * both Details and the marks on the text, so they never disagree about the same edit (QA sweep 2026-11-24, B10).
 */
export function takenOut(e: Edit): number {
  const choice = !!e.rm && (!e.ins || /\s/.test(e.rm.trim()));
  return choice ? graphemes(e.rm) : 0;
}

/** Words: runs of letters or digits, joined by an apostrophe or hyphen ("don't", "well-known"); "---" is not one (B16). */
const words = (s: string) => (s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;

export type Numbers = { kept: number; takenOut: number; activeMs: number; elapsedMs: number; sittings: number };
/** The honest numbers for Details: words kept, characters taken out along the way, writing time and sittings. */
export function numbers(tl: Timeline): Numbers {
  let out = 0;
  for (const e of tl.edits) out += takenOut(e);
  return { kept: words(tl.final), takenOut: out, activeMs: tl.activeMs, elapsedMs: tl.realDuration, sittings: tl.sittings };
}

/** "4 min", "12 s", "2 h 5 min", "3 days". Each unit is rounded once from the exact time, never from a rounded one (43ca). */
export function span(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.round(ms / 86_400_000)} days`;
}

/** "Tue 17 Nov 2026" for an entry's date. */
export const when = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** "1:05" for the replay clock. */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const quote = (s: string) => {
  const t = s.replace(/\n/g, ' new line ').trim();
  return t ? `"${t.length > 60 ? t.slice(0, 57) + '...' : t}"` : s.includes('\n') ? 'a new line' : 'a space';
};

/** A plain description of edit i for VoiceOver, with the pause before it when there was one. */
export function describe(tl: Timeline, i: number): string {
  const e = tl.edits[i];
  const m = tl.marks.find(k => k.i === i && named(k));
  const pre = m ? (m.kind === 'sitting' ? `Later, after ${span(m.real)}: ` : `After a pause of ${span(m.real)}: `) : '';
  if (e.rm && e.ins) return `${pre}replaced ${quote(e.rm)} with ${quote(e.ins)}`;
  if (e.rm) return `${pre}deleted ${quote(e.rm)}`;
  return `${pre}${graphemes(e.ins) >= BLOCK ? 'added at once' : 'typed'} ${quote(e.ins)}`;
}

/** An accessibility preference as read from the phone; undefined when it could not be read. */
export type Pref = boolean | undefined;
/**
 * How the replay opens, from Reduce Motion and VoiceOver. VoiceOver on: open on the finished text, to be stepped
 * through. It plays by itself only when both are known to be off: a preference that could not be read is treated as
 * on, never as off (QA sweep 2026-11-24, B09).
 */
export function opening(reduceMotion: Pref, screenReader: Pref): { still: boolean; finished: boolean; autoplay: boolean } {
  return {
    still: reduceMotion !== false,
    finished: screenReader === true,
    autoplay: reduceMotion === false && screenReader === false,
  };
}
