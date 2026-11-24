import { apply, diff, type Edit } from '../edits';
import {
  clock, describe as say, GHOST_MS, KEYFRAME, LEAD_IN, numbers, PAUSE_SHOWN, pieces, processMarks, SITTING_SHOWN, span, Timeline,
} from '../replay';

/** Builds edits from a list of [ms after start, text after the change, caret?]. */
function write(steps: [number, string, number?][], start = 0): Edit[] {
  let prev = '';
  const out: Edit[] = [];
  for (const [ms, next, caret] of steps) {
    const e = diff(prev, next, start + ms, caret);
    if (e) out.push(e);
    prev = next;
  }
  return out;
}
const typed = (s: string, from = 0, every = 100): [number, string][] =>
  [...s].map((_, i) => [from + i * every, s.slice(0, i + 1)] as [number, string]);

describe('the replay rebuilds every moment', () => {
  test('each step matches the text as it was', () => {
    const steps = typed('Dear diary');
    const tl = new Timeline('', write(steps), 'Dear diary');
    steps.forEach(([, text], i) => expect(tl.textAt(i + 1)).toBe(text));
    expect(tl.textAt(0)).toBe('');
  });
  test('jumping across stored full copies, both ways', () => {
    const steps = typed('x'.repeat(KEYFRAME * 2 + 37), 0, 10);
    const tl = new Timeline('', write(steps));
    for (const n of [KEYFRAME * 2 + 10, 3, KEYFRAME, KEYFRAME - 1, KEYFRAME + 1, 0, KEYFRAME * 2 + 37]) {
      expect(tl.textAt(n)).toBe('x'.repeat(n));
    }
  });
  test('a history that does not end in the saved text is refused', () => {
    expect(() => new Timeline('', write(typed('abc')), 'abd')).toThrow();
  });
  test('recording that began part-way starts from that text', () => {
    const e = diff('Kept before.', 'Kept before. New', 0)!;
    const tl = new Timeline('Kept before.', [e]);
    expect(tl.textAt(0)).toBe('Kept before.');
    expect(tl.final).toBe('Kept before. New');
  });
});

describe('pauses and sittings', () => {
  const edits = write([[0, 'a'], [200, 'ab'], [5200, 'abc'], [5300, 'abcd'], [5300 + 4 * 60_000, 'abcde'], [5300 + 26 * 3600_000, 'abcdef']]);
  const tl = new Timeline('', edits);
  test('short gaps play at real speed, long ones are shortened', () => {
    expect(tl.playT[0]).toBe(LEAD_IN);
    expect(tl.playT[1] - tl.playT[0]).toBe(200);
    expect(tl.playT[2] - tl.playT[1]).toBe(PAUSE_SHOWN);
    expect(tl.playT[3] - tl.playT[2]).toBe(100);
    expect(tl.playT[4] - tl.playT[3]).toBe(PAUSE_SHOWN);
    expect(tl.playT[5] - tl.playT[4]).toBe(SITTING_SHOWN);
  });
  test('marks: a 5 s pause is shortened without a mark, 4 min is marked, next day is a new sitting', () => {
    expect(tl.marks.map(m => [m.i, m.kind])).toEqual([[4, 'pause'], [5, 'sitting']]);
    expect(tl.sittings).toBe(2);
  });
  test('active time leaves out the long gaps, elapsed time keeps them', () => {
    expect(tl.activeMs).toBe(200 + 5000 + 100 + 60_000);
    expect(tl.realDuration).toBe(5300 + 26 * 3600_000);
  });
  test('a pause or a new sitting shows its line while it is being shown', () => {
    expect(tl.bannerAt(tl.playT[3] + 10)?.kind).toBe('pause');
    expect(tl.bannerAt(tl.playT[4] + 10)?.kind).toBe('sitting');
    expect(tl.bannerAt(tl.playT[1] + 10)).toBeUndefined();
  });
  test('the clock finds the edits due', () => {
    expect(tl.indexAt(0)).toBe(0);
    expect(tl.indexAt(LEAD_IN)).toBe(1);
    expect(tl.indexAt(tl.duration)).toBe(6);
    expect(tl.timeOf(0)).toBe(0);
    expect(tl.timeOf(6)).toBe(tl.playT[5]);
  });
  test('a pasted block is marked', () => {
    const t2 = new Timeline('', write([[0, 'Hi '], [500, 'Hi this sentence was pasted in whole']]));
    expect(t2.marks.some(m => m.kind === 'block' && m.i === 1)).toBe(true);
  });
});

describe('deleted words fade out where they were', () => {
  // "I am sad" typed, "sad" backspaced, "fine" typed.
  const steps: [number, string][] = [...typed('I am sad'), [800, 'I am sa'], [900, 'I am s'], [1000, 'I am '],
    [1100, 'I am f'], [1200, 'I am fi'], [1300, 'I am fin'], [1400, 'I am fine']];
  const tl = new Timeline('', write(steps));
  const at = (n: number) => tl.timeOf(n) + 1;
  test('a run of backspaces becomes one fading word', () => {
    const f = tl.frame(at(11));
    expect(f.text).toBe('I am ');
    expect(f.ghosts).toEqual([{ at: 5, text: 'sad', age: 1 }]);
  });
  test('the new word is written before the fading one', () => {
    const f = tl.frame(at(13));
    expect(f.text).toBe('I am fi');
    expect(f.ghosts[0]).toMatchObject({ at: 7, text: 'sad' });
    expect(pieces(f.text, f.ghosts).map(p => p.s)).toEqual(['I am fi', 'sad']);
  });
  test('the faded word is gone after its moment', () => {
    const f = tl.frame(tl.timeOf(11) + GHOST_MS + 1, 11);
    expect(f.ghosts).toEqual([]);
  });
  test('a long run of deletions still shows whole', () => {
    const word = 'unbelievably';
    const s: [number, string][] = [...typed(word)];
    for (let i = word.length - 1; i >= 0; i--) s.push([2000 + (word.length - i) * 150, word.slice(0, i)]);
    const t2 = new Timeline('', write(s));
    const f = t2.frame(t2.timeOf(t2.length) + 1);
    expect(f.ghosts.map(g => g.text)).toEqual([word]);
  });
  test('forward delete and deleting a selection', () => {
    const t3 = new Timeline('', write([[0, 'keep cut this'], [100, 'keep this', 5]]));
    expect(t3.frame(t3.timeOf(2) + 1).ghosts).toEqual([{ at: 5, text: 'cut ', age: 1 }]);
  });
  test('the caret follows the last edit', () => {
    expect(tl.frame(at(11)).caret).toBe(5);
    expect(tl.frame(at(15)).caret).toBe(9);
  });
});

describe('marks on the finished text', () => {
  test('a rewritten word is marked where its replacement starts, a long pause where writing resumed', () => {
    const steps: [number, string][] = [...typed('I am sad'), [800, 'I am sa'], [900, 'I am s'], [1000, 'I am '],
      [1100, 'I am f'], [1200, 'I am fi'], [1300, 'I am fin'], [1400, 'I am fine'], [60_000, 'I am fine.']];
    const marks = processMarks(new Timeline('', write(steps)));
    // "sad" (3 letters) is under the rewrite size, so only the pause shows
    expect(marks).toEqual([{ pos: 9, kind: 'pause', amount: 58_600 }]);
  });
  test('a typo fixed with one backspace is not marked; a deleted phrase is', () => {
    const steps: [number, string, number?][] = [[0, 'Thx'], [100, 'Th'], [200, 'The'], [300, 'The old idea is'], [400, 'The is', 4]];
    const marks = processMarks(new Timeline('', write(steps)));
    expect(marks).toEqual([{ pos: 4, kind: 'rewrite', amount: 9 }]);
  });
  test('autocorrect swapping one word for another is not a choice', () => {
    const marks = processMarks(new Timeline('', write([[0, 'I hvae'], [100, 'I have']])));
    expect(marks).toEqual([]);
  });
  test('marks move with later writing before them', () => {
    const steps: [number, string, number?][] = [[0, 'end of a thing'], [100, 'end thing', 4], [200, 'The end thing', 4]];
    expect(processMarks(new Timeline('', write(steps)))).toEqual([{ pos: 8, kind: 'rewrite', amount: 5 }]);
  });
});

describe('words for people', () => {
  test('numbers', () => {
    const steps: [number, string][] = [...typed('One two three'), [2000, 'One two '], [2100, 'One two four']];
    const n = numbers(new Timeline('', write(steps)));
    expect(n.kept).toBe(3);
    expect(n.takenOut).toBe(5);
    expect(n.sittings).toBe(1);
  });
  test('span and clock', () => {
    expect(span(12_000)).toBe('12 s');
    expect(span(4 * 60_000)).toBe('4 min');
    expect(span(125 * 60_000)).toBe('2 h 5 min');
    expect(span(26 * 3600_000)).toBe('26 h');
    expect(span(5 * 86400_000)).toBe('5 days');
    expect(clock(65_400)).toBe('1:05');
  });
  test('VoiceOver hears each edit in plain words', () => {
    const tl = new Timeline('', write([[0, 'Hi'], [100, 'Hi there'], [20_100, 'Hi'], [20_200, 'Hello', 5]]));
    expect(say(tl, 0)).toBe('typed "Hi"');
    expect(say(tl, 2)).toBe('After a pause of 20 s: deleted "there"');
    expect(say(tl, 3)).toBe('replaced "i" with "ello"');
  });
  test('the replay of an empty history is empty', () => {
    const tl = new Timeline('Kept', []);
    expect(tl.duration).toBe(0);
    expect(tl.frame(0).text).toBe('Kept');
    expect(pieces('', [])).toEqual([{ s: '' }]);
    expect(apply('a', { t: 0, at: 1, rm: '', ins: 'b' })).toBe('ab');
  });
});

describe('QA sweep 2026-11-24', () => {
  test('B10: Details and the marks count a replacement the same, in visible characters', () => {
    const tl = new Timeline('', [
      { t: 0, at: 0, rm: '', ins: 'A red fox.' },
      { t: 100, at: 2, rm: 'red fox', ins: 'blue jay' },
    ]);
    const rewrite = processMarks(tl).find(m => m.kind === 'rewrite');
    expect(rewrite?.amount).toBe(7);
    expect(numbers(tl).takenOut).toBe(7);
  });
  test('B10: deleting one flag is one character taken out, and no rewrite mark', () => {
    const flag = '\u{1F1EC}\u{1F1E7}';
    const tl = new Timeline('', [{ t: 0, at: 0, rm: '', ins: `Hi ${flag}` }, { t: 100, at: 3, rm: flag, ins: '' }]);
    expect(numbers(tl).takenOut).toBe(1);
    expect(processMarks(tl)).toEqual([]);
  });
  test('B16: a divider of punctuation is not a word; hyphenated and quoted words still are', () => {
    const tl = (s: string) => new Timeline('', [{ t: 0, at: 0, rm: '', ins: s }]);
    expect(numbers(tl('---')).kept).toBe(0);
    expect(numbers(tl("well-known don't ’tis 42 -- end")).kept).toBe(5);
  });
  test('B13: a paste and a big cut are both marks on the slider', () => {
    const p = 'twenty characters!!!';
    const tl = new Timeline('', [{ t: 0, at: 0, rm: '', ins: p }, { t: 100, at: 0, rm: p, ins: '' }]);
    expect(tl.marks.map(m => m.kind).sort()).toEqual(['block', 'cut']);
    expect(tl.bannerAt(tl.timeOf(2))).toBeUndefined();
    expect(say(tl, 1)).toBe(`deleted "${p}"`);
  });
});
