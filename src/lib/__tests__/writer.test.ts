import { apply, type Edit, Recorder } from '../edits';
import { Writer } from '../writer';

/** A journal that can be told to fail, and checks every saved history rebuilds the saved text. */
function journal(start = '') {
  const saved: Edit[] = [];
  let text = start;
  let broken = false;
  return {
    saved,
    get text() { return text; },
    break(on: boolean) { broken = on; },
    save(e: Edit, next: string) {
      if (broken) throw new Error('disk full');
      saved.push(e);
      text = next;
    },
    rebuilt: () => saved.reduce(apply, start),
  };
}

/** A seeded random number generator (mulberry32), so a failing run can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function setup(start = '') {
  let now = 1000;
  const j = journal(start);
  const w = new Writer(new Recorder(start, -Infinity, () => now), (e, t) => j.save(e, t), undefined, () => now);
  return { j, w, tick: (ms = 10) => { now += ms; } };
}
const at = (n: number) => ({ start: n, end: n });

test('a failed save keeps the edit and every later one, and the next save stores them all in order', () => {
  const { j, w, tick } = setup();
  for (const s of ['I', 'I ', 'I a']) { expect(w.change(s, at(s.length))).toBeNull(); tick(); }
  j.break(true);
  for (const s of ['I am', 'I am ']) { expect(w.change(s, at(s.length))).toBeInstanceOf(Error); tick(); }
  expect(w.unsaved).toBe(2);
  expect(j.text).toBe('I a');
  expect(j.rebuilt()).toBe('I a');
  expect(w.flush()).toBeInstanceOf(Error); // still failing: nothing lost, nothing out of order
  j.break(false);
  expect(w.change('I am f', at(6))).toBeNull();
  expect(w.unsaved).toBe(0);
  expect(j.text).toBe('I am f');
  expect(j.rebuilt()).toBe('I am f');
  expect(j.saved.map(e => e.ins).join('')).toBe('I am f');
});

test('a retry with nothing new typed saves what was waiting', () => {
  const { j, w } = setup();
  j.break(true);
  expect(w.change('a', at(1))).toBeInstanceOf(Error);
  j.break(false);
  expect(w.flush()).toBeNull();
  expect(w.unsaved).toBe(0);
  expect(j.rebuilt()).toBe('a');
});

test('the cursor sent with a deletion tells a forward delete from a backspace over repeated letters', () => {
  // "aaaa": forward delete at 1 leaves the cursor at 1; backspace at 3 leaves it at 2.
  const { j, w } = setup('aaaa');
  w.change('aaa', at(1));
  w.change('aa', at(2));
  expect(j.saved.map(e => [e.at, e.rm])).toEqual([[1, 'a'], [2, 'a']]);
});

test('typing into repeated letters goes where the cursor is', () => {
  const { j, w } = setup('aaaa');
  w.change('aaaaa', at(2));
  expect(j.saved[0]).toMatchObject({ at: 1, ins: 'a', rm: '' });
});

test('typing over a selection, a paste and an autocorrect each land where they happened', () => {
  const { j, w } = setup('the cat sat');
  w.change('the dog sat', at(7)); // select "cat", type "dog"
  w.change('the dog dog sat', at(12)); // paste "dog " after "the dog "
  w.change('teh dog dog sat', at(3)); // a slip...
  w.change('the dog dog sat', at(3)); // ...autocorrected
  expect(j.saved.map(e => [e.at, e.rm, e.ins])).toEqual([[4, 'cat', 'dog'], [8, '', 'dog '], [1, 'he', 'eh'], [1, 'eh', 'he']]);
  expect(j.rebuilt()).toBe('the dog dog sat');
});

test('a change sent without its cursor is placed from the last cursor the text box reported', () => {
  const { j, w } = setup('aaaa');
  w.select(at(1)); // a tap
  w.change('aaaaa'); // a key at 1
  w.change('aaaa'); // a backspace at 2
  expect(j.saved.map(e => [e.at, e.rm, e.ins])).toEqual([[1, '', 'a'], [1, 'a', '']]);
});

test('a cursor report that comes after its change does not move the next change', () => {
  // iOS sends the change first, then the same cursor again as a selection report.
  const { j, w } = setup('ab');
  w.change('aab', at(1));
  w.select(at(1));
  w.change('aaab', at(2));
  w.select(at(2));
  expect(j.saved.map(e => e.at)).toEqual([0, 1]);
});

test('edits keep the moment each change arrived', () => {
  const { j, w, tick } = setup();
  w.change('a', at(1));
  tick(5000);
  w.change('ab', at(2));
  expect(j.saved[1].t - j.saved[0].t).toBe(5000);
});

test('simulated writing: every edit lands exactly where it happened, whatever the letters', () => {
  // Thousands of random keys, deletions both ways, selections typed over and pastes, in a text of only a's and b's
  // so almost every change could slide. Each letter is followed by who typed it, so the wrong one of two identical
  // letters is caught.
  const rnd = random(7);
  for (let run = 0; run < 300; run++) {
    const { j, w } = setup();
    let text = '';
    let ids: number[] = [];
    const truth: { ids: string; pure: boolean; id: number }[] = [];
    let id = 0;
    for (let k = 0; k < 60; k++) {
      const pick = (n: number) => Math.floor(rnd() * n);
      const word = () => Array.from({ length: 1 + pick(3) }, () => (rnd() < 0.5 ? 'a' : 'b')).join('');
      let a = pick(text.length + 1);
      let rm = 0;
      const kind = text.length ? pick(4) : 0;
      if (kind === 1) rm = 1; // forward delete at a
      else if (kind === 2) { if (!a) a = 1; a -= 1; rm = 1; } // backspace: the letter before the cursor
      else if (kind === 3) rm = pick(text.length - a + 1); // a selection typed over or pasted over
      const ins = kind === 0 || kind === 3 ? word() : '';
      const next = text.slice(0, a) + ins + text.slice(a + rm);
      if (next === text) continue;
      const newIds = ins.split('').map(() => ++id);
      ids = [...ids.slice(0, a), ...newIds, ...ids.slice(a + rm)];
      truth.push({ ids: ids.join(), pure: !rm || !ins, id });
      w.change(next, at(a + ins.length));
      text = next;
    }
    expect(j.rebuilt()).toBe(text);
    // Replay the saved edits with the same letter identities: a pure insert or delete must keep exactly who typed what.
    let got: number[] = [];
    let gid = 0;
    j.saved.forEach((e, k) => {
      const fresh = e.ins.split('').map(() => ++gid);
      got = [...got.slice(0, e.at), ...fresh, ...got.slice(e.at + e.rm.length)];
      // Typing over a selection is saved as its smallest change, which may keep a letter the writer retyped; the
      // text is checked there (above) and the letters are lined up again.
      if (truth[k].pure) expect(got.join()).toBe(truth[k].ids);
      else { got = truth[k].ids.split(',').filter(Boolean).map(Number); gid = truth[k].id; }
    });
  }
});
