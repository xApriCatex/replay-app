import { apply, diff, type Edit, isBoundary, Recorder } from '../edits';

const roundTrip = (a: string, b: string, caret?: number) => {
  const e = diff(a, b, 1, caret);
  expect(e).not.toBeNull();
  expect(apply(a, e!)).toBe(b);
  // never a broken half of a visible character on either side
  expect(isBoundary(a, e!.at)).toBe(true);
  expect(isBoundary(a, e!.at + e!.rm.length)).toBe(true);
  expect(isBoundary(b, e!.at + e!.ins.length)).toBe(true);
  return e!;
};

describe('one change becomes one edit', () => {
  test('typing at the end', () => {
    expect(roundTrip('Dear', 'Dear ')).toMatchObject({ at: 4, rm: '', ins: ' ' });
  });
  test('backspace', () => {
    expect(roundTrip('hello', 'hell')).toMatchObject({ at: 4, rm: 'o', ins: '' });
  });
  test('autocorrect swaps a whole word', () => {
    expect(roundTrip('I hvae a cat', 'I have a cat')).toMatchObject({ at: 3, rm: 'va', ins: 'av' });
  });
  test('a tapped suggestion replaces the half-typed word', () => {
    expect(roundTrip('see you tom', 'see you tomorrow ')).toMatchObject({ at: 11, rm: '', ins: 'orrow ' });
  });
  test('paste over a selection', () => {
    expect(roundTrip('one two three', 'one 2 and 3 three')).toMatchObject({ at: 4, rm: 'two', ins: '2 and 3' });
  });
  test('undo puts the text back as an ordinary edit', () => {
    const e = roundTrip('a long sentence', 'a sentence');
    expect(e.rm).toBe('long ');
    expect(roundTrip('a sentence', 'a long sentence').ins).toBe('long ');
  });
  test('no change is no edit', () => {
    expect(diff('same', 'same', 1)).toBeNull();
  });
  test('clearing everything and starting again', () => {
    expect(roundTrip('all of it', '')).toMatchObject({ at: 0, rm: 'all of it', ins: '' });
  });
});

describe('a change that could sit in several places', () => {
  test('without a clue the text is still right', () => {
    roundTrip('aaaa', 'aaaaa');
  });
  test('the cursor clue picks the place', () => {
    expect(roundTrip('aaaa', 'aaaaa', 1).at).toBe(0);
    expect(roundTrip('aaaa', 'aaaaa', 3).at).toBe(2);
    expect(roundTrip('aaaa', 'aaa', 1).at).toBe(1);
  });
  test('a wrong clue is kept inside the possible places', () => {
    expect(roundTrip('xaay', 'xaaay', 99).at).toBeLessThanOrEqual(3);
    expect(roundTrip('xaay', 'xaaay', -5).at).toBeGreaterThanOrEqual(1);
  });
  test('double letters typed in the middle', () => {
    roundTrip('ballon', 'balloon', 5);
  });
});

describe('emoji and accents are never split', () => {
  test.each([
    ['face', 'ok ', 'ok 😀'],
    ['deleting a face', 'ok 😀', 'ok '],
    ['one face for another (same first half)', 'x😀y', 'x😃y'],
    ['skin tone added', 'hi 👋', 'hi 👋🏽'],
    ['skin tone removed', 'hi 👋🏽', 'hi 👋'],
    ['family joined', '👨', '👨‍👩‍👧'],
    ['family shrinks', '👨‍👩‍👧', '👨‍👩'],
    ['flag after flag', '🇬🇧', '🇬🇧🇫🇷'],
    ['flag changed', '🇬🇧🇫🇷', '🇬🇧🇩🇪'],
    ['accent added by a combining mark', 'cafe', 'café'],
    ['combining mark removed', 'café', 'cafe'],
    ['emoji style selector', 'love ❤', 'love ❤️'],
    ['keycap', 'press 1', 'press 1️⃣'],
  ])('%s', (_n, a, b) => {
    roundTrip(a, b);
  });
});

describe('random changes always rebuild exactly', () => {
  // Deterministic pseudo-random so a failure can be replayed.
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const bits = ['a', 'b', ' ', 'é', 'é', '😀', '👋🏽', '🇬🇧', '👨‍👩‍👧', '\n', 'aa', 'the '];
  const piece = () => bits[Math.floor(rnd() * bits.length)];
  test('two thousand random edits', () => {
    let text = '';
    const edits: Edit[] = [];
    for (let i = 0; i < 2000; i++) {
      const at = Math.floor(rnd() * (text.length + 1));
      const cut = Math.floor(rnd() * 4);
      let next = text.slice(0, at) + (rnd() < 0.6 ? piece() + piece() : '') + text.slice(Math.min(text.length, at + cut));
      if (next === text) next += 'z';
      const e = diff(text, next, i, rnd() < 0.5 ? at : undefined)!;
      expect(apply(text, e)).toBe(next);
      edits.push(e);
      text = next;
    }
    expect(edits.reduce(apply, '')).toBe(text);
  });
});

describe('the recorder', () => {
  test('keeps time moving forward and order exact', () => {
    let clock = 1000;
    const r = new Recorder('', -Infinity, () => clock);
    const a = r.change('h')!;
    clock = 900; // the wall clock jumped back
    const b = r.change('hi')!;
    expect(b.t).toBeGreaterThan(a.t);
    expect(r.change('hi')).toBeNull();
    expect(r.text).toBe('hi');
  });
  test('a reopened entry carries on after its last stored edit', () => {
    const r = new Recorder('old text', 5000, () => 10);
    expect(r.change('old text!')!.t).toBeGreaterThan(5000);
  });
});

describe('a damaged history is caught', () => {
  test('an edit that does not fit throws', () => {
    expect(() => apply('abc', { t: 0, at: 1, rm: 'x', ins: '' })).toThrow();
    expect(() => apply('abc', { t: 0, at: 9, rm: '', ins: 'x' })).toThrow();
  });
});

test('B08: a clock set back between sittings keeps the real gaps between the new edits', () => {
  let now = 40_000;
  const r = new Recorder('old', 100_000, () => now);
  const a = r.change('old!')!;
  now = 50_000; // ten real seconds later, the clock still behind the stored edit
  const b = r.change('old!?')!;
  expect(a.t).toBeGreaterThan(100_000);
  expect(b.t - a.t).toBeCloseTo(10_000, 3);
});
