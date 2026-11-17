import { apply, type Edit, Recorder } from '../edits';
import { Writer } from '../writer';

/** A journal that can be told to fail, and checks every saved history rebuilds the saved text. */
function journal() {
  const saved: Edit[] = [];
  let text = '';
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
    rebuilt: () => saved.reduce(apply, ''),
  };
}

function setup(start = '') {
  let now = 1000;
  const j = journal();
  const w = new Writer(new Recorder(start, -Infinity, () => now), (e, t) => j.save(e, t), undefined, () => now);
  return { j, w, tick: (ms = 10) => { now += ms; } };
}

test('a failed save keeps the edit and every later one, and the next save stores them all in order', () => {
  const { j, w, tick } = setup();
  for (const s of ['I', 'I ', 'I a']) { w.change(s); tick(60); expect(w.commit()).toBeNull(); tick(); }
  j.break(true);
  for (const s of ['I am', 'I am ']) { w.change(s); tick(60); expect(w.commit()).toBeInstanceOf(Error); tick(); }
  expect(w.unsaved).toBe(2);
  expect(j.text).toBe('I a');
  expect(j.rebuilt()).toBe('I a');
  j.break(false);
  w.change('I am f'); tick(60);
  expect(w.commit()).toBeNull();
  expect(w.unsaved).toBe(0);
  expect(j.text).toBe('I am f');
  expect(j.rebuilt()).toBe('I am f');
  expect(j.saved.map(e => e.ins).join('')).toBe('I am f');
});

test('the cursor after the change places a forward delete, whichever event arrives first', () => {
  // "aaaa", cursor between the 2nd and 3rd a, forward delete: the 3rd a goes and the cursor stays at 2.
  for (const order of ['text first', 'cursor first'] as const) {
    const { j, w, tick } = setup('aaaa');
    w.select({ start: 2, end: 2 });
    tick(1000);
    if (order === 'text first') { w.change('aaa'); w.select({ start: 2, end: 2 }); } else { w.select({ start: 2, end: 2 }); w.change('aaa'); }
    w.commit();
    expect(j.saved[0]).toMatchObject({ at: 2, rm: 'a', ins: '' });
  }
});

test('a deletion with no cursor report of its own did not move the cursor, so it was a forward delete', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 3, end: 3 });
  tick(1000);
  w.change('aaa');
  tick(60);
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 3, rm: 'a' });
});

test('typing with no cursor report moves on from where the cursor was', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(1000);
  w.change('aaaaa');
  tick(60);
  w.change('aaaaaa');
  w.commit(true);
  expect(j.saved.map(e => e.at)).toEqual([1, 2]);
});

test('typing into repeated letters goes where the cursor is', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(1000);
  w.change('aaaaa');
  w.select({ start: 2, end: 2 });
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 1, ins: 'a' });
});

test('two changes before a commit are both kept, in order', () => {
  const { j, w } = setup('');
  w.change('a');
  w.change('ab');
  expect(w.unsaved).toBe(2);
  w.commit(true);
  expect(j.saved.map(e => e.ins)).toEqual(['a', 'b']);
  expect(j.saved[1].t).toBeGreaterThan(j.saved[0].t);
});

test('each change keeps its own cursor report when several are saved together', () => {
  // Two letters typed into "aaaa", at 1 then at 2, both saved by one commit.
  for (const order of ['text first', 'cursor first'] as const) {
    const { j, w, tick } = setup('aaaa');
    w.select({ start: 1, end: 1 });
    tick(1000);
    const step = (next: string, at: number) => {
      if (order === 'text first') { w.change(next); w.select({ start: at, end: at }); } else { w.select({ start: at, end: at }); w.change(next); }
    };
    step('aaaaa', 2);
    tick(100);
    step('aaaaaa', 3);
    w.commit();
    expect(j.saved.map(e => e.at)).toEqual([1, 2]);
  }
});

test('edits keep the moment each change arrived, not the moment they were saved', () => {
  const { j, w, tick } = setup('');
  w.change('a'); w.select({ start: 1, end: 1 });
  tick(200);
  w.change('ab'); w.select({ start: 2, end: 2 });
  tick(5000);
  w.commit();
  expect(j.saved[1].t - j.saved[0].t).toBe(200);
});

test('a change still waiting for its cursor report waits a moment, then goes with the estimate', () => {
  const { j, w, tick } = setup('');
  w.change('a');
  expect(w.commit()).toBeNull();
  expect(j.saved).toHaveLength(0);
  expect(w.unsaved).toBe(1);
  tick(60);
  w.commit();
  expect(j.saved).toHaveLength(1);
  expect(w.unsaved).toBe(0);
});
