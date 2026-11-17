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
  for (const s of ['I', 'I ', 'I a']) { w.change(s); tick(); expect(w.commit()).toBeNull(); tick(); }
  j.break(true);
  for (const s of ['I am', 'I am ']) { w.change(s); tick(); expect(w.commit()).toBeInstanceOf(Error); tick(); }
  expect(w.unsaved).toBe(2);
  expect(j.text).toBe('I a');
  expect(j.rebuilt()).toBe('I a');
  j.break(false);
  w.change('I am f'); tick();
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

test('a backspace with no cursor report is worked out from where the cursor was', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 3, end: 3 });
  tick(1000);
  w.change('aaa');
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 2, rm: 'a' });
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
  w.commit();
  expect(j.saved.map(e => e.ins)).toEqual(['a', 'b']);
  expect(j.saved[1].t).toBeGreaterThan(j.saved[0].t);
});
