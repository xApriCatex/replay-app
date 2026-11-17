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
    tick(60);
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
  tick(60);
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 1, ins: 'a' });
});

test('a tap that moves the cursor just before typing is a move, not the cursor of the typing', () => {
  // "aaaa", cursor at the end; tap to put it at 1, type "a" 10 ms later, its cursor report (2) comes 10 ms after that.
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(10);
  w.change('aaaaa');
  tick(10);
  w.select({ start: 2, end: 2 });
  tick(60);
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 1, ins: 'a' });
});

test('a forward delete followed quickly by a backspace whose cursor report comes first', () => {
  // "aaaa", cursor at 2: forward delete (no report, the cursor stays), then 20 ms later a backspace, report first.
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 2, end: 2 });
  tick(1000);
  w.commit();
  w.change('aaa');
  tick(20);
  w.select({ start: 1, end: 1 });
  w.change('aa');
  tick(60);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([2, 1]);
});

test('a long burst with many cursor reports is still matched report by report', () => {
  const { j, w, tick } = setup('');
  const s = 'abcdefghijkl';
  for (let i = 1; i <= s.length; i++) { w.change(s.slice(0, i)); w.select({ start: i, end: i }); tick(10); }
  tick(60);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([...s].map((_, i) => i));
  expect(j.rebuilt()).toBe(s);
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
    tick(60);
    w.commit();
    expect(j.saved.map(e => e.at)).toEqual([1, 2]);
  }
});

test('edits keep the moment each change arrived, not the moment they were saved', () => {
  const { j, w, tick } = setup('');
  w.change('a'); w.select({ start: 1, end: 1 });
  tick(200);
  w.change('ab'); w.select({ start: 2, end: 2 });
  tick(60);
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

test('simulated writing sessions: every edit lands where it really happened', () => {
  // Text from two letters only, so nearly every edit sits in a run of identical letters where only the cursor can tell
  // the places apart. Actions come 30-300 ms apart; each cursor report arrives 0-10 ms before or after its change;
  // a forward delete sends none; taps move the cursor.
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let run = 0; run < 500; run++) {
    let now = 1000;
    const j = journal();
    const w = new Writer(new Recorder('', -Infinity, () => now), (e, t) => j.save(e, t), undefined, () => now);
    let text = '';
    let cur = 0;
    const truth: number[] = [];
    const log: string[] = [];
    const _sel = w.select.bind(w); const _ch = w.change.bind(w); const _co = w.commit.bind(w);
    w.select = s => { log.push(`${now} sel ${s.end}`); _sel(s); };
    w.change = n => { log.push(`${now} txt ${n}`); _ch(n); };
    w.commit = (a?: boolean) => { log.push(`${now} commit`); return _co(a); };
    for (let step = 0; step < 40; step++) {
      now += 30 + Math.floor(rnd() * 270);
      const r = rnd();
      let next = text;
      let at = cur;
      let report = true;
      if (r < 0.15 && text.length) { cur = Math.floor(rnd() * (text.length + 1)); w.select({ start: cur, end: cur }); continue; }
      if (r < 0.65 || !text.length) { next = text.slice(0, cur) + (rnd() < 0.5 ? 'a' : 'b') + text.slice(cur); at = cur; cur += 1; }
      else if (r < 0.85 && cur > 0) { next = text.slice(0, cur - 1) + text.slice(cur); at = cur - 1; cur -= 1; }
      else if (cur < text.length) { next = text.slice(0, cur) + text.slice(cur + 1); at = cur; report = false; }
      else continue;
      truth.push(at);
      text = next;
      const sel = { start: cur, end: cur };
      const lag = Math.floor(rnd() * 11);
      if (!report) w.change(next);
      else if (rnd() < 0.5) { w.change(next); now += lag; w.select(sel); } else { w.select(sel); now += lag; w.change(next); }
      if (rnd() < 0.3) w.commit();
    }
    now += 100;
    w.commit(true);
    expect(j.rebuilt()).toBe(text);
    if (JSON.stringify(j.saved.map(e => e.at)) !== JSON.stringify(truth)) throw new Error(`run ${run}: ${JSON.stringify(log)}
want ${truth}
got  ${j.saved.map(e => e.at)}`);
  }
});
