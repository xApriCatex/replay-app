// Turns "the text before" and "the text after" into one edit record. The phone's keyboard never tells us which keys
// were pressed (autocorrect, suggestions, paste and dictation all arrive as finished text), so every change is worked
// out by comparing the two texts. Positions are JavaScript string positions (UTF-16), and every edit is widened to
// whole visible characters so an emoji or an accented letter is never split in half.

export type Edit = {
  /** When the change reached the app, in milliseconds since 1970 (fractional: sub-millisecond order is kept). */
  t: number;
  /** Where the change starts, in the text before it. */
  at: number;
  /** The text taken out (may be empty). */
  rm: string;
  /** The text put in (may be empty). */
  ins: string;
};

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

function codePointAt(s: string, i: number): number {
  return s.codePointAt(i) ?? 0;
}

// Every combining mark in Unicode (Hindi, Thai, Arabic vowel signs and the like), not only the Latin accents: कि is
// one visible character, not two (Codex re-read 2026-11-24, 11).
const MARK = /\p{M}/u;

/** Code points that never start a visible character of their own: they join the one before. */
function joinsPrevious(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) || // combining accents
    (cp > 0x7f && MARK.test(String.fromCodePoint(cp))) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) || // combining marks for symbols, keycap
    (cp >= 0xfe00 && cp <= 0xfe0f) || // variation selectors (emoji style)
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    cp === 0x200d || // zero-width joiner
    (cp >= 0x1f3fb && cp <= 0x1f3ff) || // skin tones
    (cp >= 0xe0020 && cp <= 0xe007f) || // tag letters (flag sequences)
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

const isRegional = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;

/** The code point that ends just before position i (or 0 at the start). */
function cpBefore(s: string, i: number): number {
  if (i <= 0) return 0;
  const c = s.charCodeAt(i - 1);
  if (isLow(c) && i >= 2 && isHigh(s.charCodeAt(i - 2))) return codePointAt(s, i - 2);
  return c;
}
function cpLenBefore(s: string, i: number): number {
  return i >= 2 && isLow(s.charCodeAt(i - 1)) && isHigh(s.charCodeAt(i - 2)) ? 2 : 1;
}

/** True when a cut at position i would not split a visible character. */
export function isBoundary(s: string, i: number): boolean {
  if (i <= 0 || i >= s.length) return true;
  if (isLow(s.charCodeAt(i)) && isHigh(s.charCodeAt(i - 1))) return false;
  const cp = codePointAt(s, i);
  if (joinsPrevious(cp)) return false;
  const before = cpBefore(s, i);
  if (before === 0x200d) return false; // the character after a joiner belongs to the sequence
  if (isRegional(cp) && isRegional(before)) {
    // Flags are pairs of regional letters: count the run before i; an odd run means i is inside a pair.
    let n = 0;
    let j = i;
    while (j > 0 && isRegional(cpBefore(s, j))) { n++; j -= cpLenBefore(s, j); }
    return n % 2 === 0;
  }
  return true;
}

/** How many visible characters a piece of text is: a flag, an emoji with a skin tone or an accented letter is one. */
export function graphemes(s: string): number {
  // One pass, the same rules as isBoundary, keeping a running count of flag letters: asking isBoundary at every
  // position walked back over the whole run each time, so a paste of many flags froze the phone (Codex re-read
  // 2026-11-24, 9).
  let n = 0;
  let run = 0; // regional letters in a row just before i
  let prev = 0;
  for (let i = 0; i < s.length;) {
    const c = s.charCodeAt(i);
    const paired = isHigh(c) && i + 1 < s.length && isLow(s.charCodeAt(i + 1));
    const cp = paired ? codePointAt(s, i) : c;
    const joins = i > 0 && (joinsPrevious(cp) || prev === 0x200d || (isRegional(cp) && isRegional(prev) && run % 2 === 1));
    if (!joins) n++;
    run = isRegional(cp) ? run + 1 : 0;
    prev = cp;
    i += paired ? 2 : 1;
  }
  return n;
}

function boundaryDown(s: string, i: number): number {
  while (i > 0 && !isBoundary(s, i)) i--;
  return i;
}

/**
 * The single edit that turns `prev` into `next`, or null when they are the same.
 * `caret` (optional) is where the cursor was reported after the change. It is only a clue: when the change could
 * sit in more than one place (typing "a" into "aaaa"), the clue picks the place; the text is right either way.
 */
export function diff(prev: string, next: string, t: number, caret?: number): Edit | null {
  if (prev === next) return null;
  const min = Math.min(prev.length, next.length);
  let pre = 0;
  while (pre < min && prev.charCodeAt(pre) === next.charCodeAt(pre)) pre++;
  let suf = 0;
  while (suf < min && prev.charCodeAt(prev.length - 1 - suf) === next.charCodeAt(next.length - 1 - suf)) suf++;

  // Every start between lo and hi gives a correct edit of the smallest size.
  const size = Math.max(prev.length, next.length) - min; // for a pure insert or delete
  let at: number;
  if (pre + suf >= min) {
    // Pure insertion or deletion: it can slide anywhere the repeated text allows.
    const lo = min - Math.min(suf, min);
    const hi = Math.min(pre, min);
    at = hi;
    if (caret !== undefined && Number.isFinite(caret)) {
      const want = next.length > prev.length ? caret - size : caret;
      at = Math.max(lo, Math.min(hi, Math.round(want)));
    }
  } else {
    at = pre;
  }
  let endPrev = at + (prev.length > next.length && pre + suf >= min ? size : 0);
  let endNext = at + (next.length > prev.length && pre + suf >= min ? size : 0);
  if (pre + suf < min) {
    endPrev = prev.length - suf;
    endNext = next.length - suf;
  }

  // Widen to whole visible characters in both texts (the texts agree before `at` and after the ends).
  for (;;) {
    const a = Math.min(boundaryDown(prev, at), boundaryDown(next, at));
    let ep = endPrev;
    let en = endNext;
    while (!(isBoundary(prev, ep) && isBoundary(next, en))) { ep++; en++; }
    if (a === at && ep === endPrev && en === endNext) break;
    at = a; endPrev = ep; endNext = en;
  }
  return { t, at, rm: prev.slice(at, endPrev), ins: next.slice(at, endNext) };
}

/** Applies one edit. Throws if the edit does not fit the text, so a damaged history is caught, never shown. */
export function apply(text: string, e: Edit): string {
  if (e.at < 0 || e.at > text.length || text.slice(e.at, e.at + e.rm.length) !== e.rm) {
    throw new Error(`edit does not fit at ${e.at}`);
  }
  return text.slice(0, e.at) + e.ins + text.slice(e.at + e.rm.length);
}

/**
 * Keeps the last text and turns each change into an edit. One recorder per open entry.
 * `now` gives the time; the default joins the wall clock to the high-resolution timer so edits stay in order
 * and keep sub-millisecond spacing even if the wall clock is adjusted while writing.
 */
export class Recorder {
  private last: string;
  private lastT = -Infinity;
  /**
   * Added to every time from the clock. When the clock is found behind the entry's last stored edit (it was set back
   * between sittings), the whole sitting is moved just after that edit, so its edits keep their real spacing instead
   * of all being squeezed onto the last stored moment (QA sweep 2026-11-24, B08).
   */
  private shift = 0;
  /**
   * `after` is the time of the entry's last stored edit, so a reopened entry keeps its order. `afterWall` is the phone's
   * clock at that edit, when known: the entry's earlier move forward (after - afterWall) carries on into this sitting,
   * so the time away between sittings is kept even when the clock was set back in an earlier one (Codex re-read
   * 2026-11-24, 4: a second sitting after a clock change was squeezed onto the first).
   */
  constructor(start: string, after = -Infinity, private now: () => number = steadyNow, afterWall = 0) {
    this.last = start;
    this.lastT = after;
    if (afterWall > 0 && after > afterWall) this.shift = after - afterWall;
  }
  get text() { return this.last; }
  /** The phone's clock at an edit this recorder made (its time less the move forward). */
  wallOf(e: Edit): number { return e.t - this.shift; }
  /** Call on every change with the whole new text. Returns the edit, or null when nothing changed. */
  change(next: string, caret?: number, at?: number): Edit | null {
    let t = (at ?? this.now()) + this.shift;
    if (t <= this.lastT) { // never two edits at the same moment, never backwards
      this.shift += this.lastT + 0.001 - t;
      t = this.lastT + 0.001;
    }
    const e = diff(this.last, next, t, caret);
    if (!e) return null;
    this.last = next;
    this.lastT = t;
    return e;
  }
}

/**
 * A clock for measuring how long between two moments (a tap burst, a frame): it only moves forward, whatever is done to
 * the phone's date and time. Never use the wall clock (Date.now) for that: set back an hour, it stretched a 450 ms tap
 * guard to an hour (QA sweep 2026-11-24, B12).
 */
export function monoNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

const wallAtStart = Date.now();
const perfAtStart = typeof performance !== 'undefined' ? performance.now() : 0;
export function steadyNow(): number {
  if (typeof performance === 'undefined') return Date.now();
  return wallAtStart + (performance.now() - perfAtStart);
}
