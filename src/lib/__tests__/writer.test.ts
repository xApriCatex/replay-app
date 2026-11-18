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

/**
 * How many edits land on different letters than in `truth`. Each letter is followed by who typed it, so deleting
 * the first or the second of two identical letters is a different edit. One exception, a true tie: two one-letter
 * deletions of the same letter, under 50 ms apart, with one cursor report between them, read the same either way
 * (the first deleted forward and the second backspaced, or the other way round) and remove the same two letters.
 * Only such a pair is let off, only when the letters agree again right after it, and only when the one cursor report
 * near it fits both readings.
 */
function differs(truth: number[], saved: Edit[], reports: { at: number; pos: number }[]) {
  const got = saved.map(e => e.at);
  const play = (ats: number[]) => {
    const ids: number[] = [];
    return ats.map((at, k) => { ids.splice(at, saved[k].rm.length, ...(saved[k].rm ? [] : [k])); return ids.join(); });
  };
  const a = play(truth);
  const b = play(got);
  const tie = (k: number) => k + 1 < saved.length && a[k + 1] === b[k + 1]
    && [k, k + 1].every(i => saved[i].rm.length === 1 && !saved[i].ins)
    && saved[k].rm === saved[k + 1].rm && saved[k + 1].t - saved[k].t < 50
    // ...and the reports cannot tell the readings apart: one report near the pair, where both readings leave the cursor.
    && (r => r.length === 1 && r[0].pos === Math.min(got[k], got[k + 1]) && r[0].pos === Math.min(truth[k], truth[k + 1]))(
      reports.filter(x => x.at >= saved[k].t - 5 && x.at <= saved[k + 1].t + 10 // the simulation's report lag
        && x.pos !== Math.min(got[k], got[k + 1]) + 1)); // the cursor before the pair: an earlier key's late report
  return a.filter((s, k) => s !== b[k] && !tie(k)).length;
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
  const j = journal();
  const w = new Writer(new Recorder(start, -Infinity, () => now), (e, t) => j.save(e, t), undefined, () => now);
  return { j, w, tick: (ms = 10) => { now += ms; } };
}

test('a failed save keeps the edit and every later one, and the next save stores them all in order', () => {
  const { j, w, tick } = setup();
  for (const s of ['I', 'I ', 'I a']) { w.change(s); tick(110); expect(w.commit()).toBeNull(); tick(); }
  j.break(true);
  for (const s of ['I am', 'I am ']) { w.change(s); tick(110); expect(w.commit()).toBeInstanceOf(Error); tick(); }
  expect(w.unsaved).toBe(2);
  expect(j.text).toBe('I a');
  expect(j.rebuilt()).toBe('I a');
  j.break(false);
  w.change('I am f'); tick(110);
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
    tick(110);
    w.commit();
    expect(j.saved[0]).toMatchObject({ at: 2, rm: 'a', ins: '' });
  }
});

test('a deletion with no cursor report of its own did not move the cursor, so it was a forward delete', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 3, end: 3 });
  tick(1000);
  w.change('aaa');
  tick(110);
  w.commit();
  expect(j.saved[0]).toMatchObject({ at: 3, rm: 'a' });
});

test('typing with no cursor report moves on from where the cursor was', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(1000);
  w.change('aaaaa');
  tick(110);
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
  tick(110);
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
  tick(110);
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
  tick(110);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([2, 1]);
});

test('a long burst with many cursor reports is still matched report by report', () => {
  const { j, w, tick } = setup('');
  const s = 'abcdefghijkl';
  for (let i = 1; i <= s.length; i++) { w.change(s.slice(0, i)); w.select({ start: i, end: i }); tick(10); }
  tick(110);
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
    tick(110);
    w.commit();
    expect(j.saved.map(e => e.at)).toEqual([1, 2]);
  }
});

test('edits keep the moment each change arrived, not the moment they were saved', () => {
  const { j, w, tick } = setup('');
  w.change('a'); w.select({ start: 1, end: 1 });
  tick(200);
  w.change('ab'); w.select({ start: 2, end: 2 });
  tick(110);
  w.commit();
  expect(j.saved[1].t - j.saved[0].t).toBe(200);
});

test('a change still waiting for its cursor report waits a moment, then goes with the estimate', () => {
  const { j, w, tick } = setup('');
  w.change('a');
  expect(w.commit()).toBeNull();
  expect(j.saved).toHaveLength(0);
  expect(w.unsaved).toBe(1);
  tick(110);
  w.commit();
  expect(j.saved).toHaveLength(1);
  expect(w.unsaved).toBe(0);
});

test('simulated writing sessions: every edit lands where it really happened', () => {
  // Text from two letters only, so nearly every edit sits in a run of identical letters where only the cursor can tell
  // the places apart. Actions come 30-300 ms apart; each cursor report arrives 0-10 ms before or after its change;
  // a forward delete sends none; taps move the cursor.
  const rnd = random(7);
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
      // A tap is a separate gesture, at least 60 ms from the keys around it (one 40 ms after a forward delete would look
      // exactly like that key's late cursor report, a real tie no rule can settle).
      if (r < 0.15 && text.length) { now += 60; cur = Math.floor(rnd() * (text.length + 1)); w.select({ start: cur, end: cur }); now += 60; continue; }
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

test('a tap before a long run of typing, each letter with its report, is still a tap', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(10);
  w.change('aaaaa');
  tick(15);
  w.select({ start: 2, end: 2 });
  let s = 'aaaaa';
  for (let i = 3; i <= 9; i++) { tick(40); s += 'a'; w.change(s); w.select({ start: i, end: i }); }
  tick(100);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test('a change whose report is late is not saved before the report can arrive, even after long typing', () => {
  const { j, w, tick } = setup('a'.repeat(40));
  w.select({ start: 2, end: 2 });
  tick(1000);
  w.commit();
  let s = 'a'.repeat(40);
  for (let i = 0; i < 26; i++) { s = s.slice(1); w.change(s); if (i < 25) tick(40); }
  tick(40);
  s = s.slice(1);
  w.change(s);
  tick(10);
  w.commit();
  tick(10);
  w.select({ start: 1, end: 1 });
  tick(100);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([...Array(26).fill(2), 1]);
});

test('two changes, then both their reports, each report goes to its own change in order', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(1000);
  w.commit();
  w.change('aaaaa');
  tick(30);
  w.change('aaaaaa');
  tick(10);
  w.select({ start: 2, end: 2 });
  tick(5);
  w.select({ start: 3, end: 3 });
  tick(155);
  w.change('aaaaa');
  tick(100);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([1, 2, 3]);
});

test('a report is not moved onto a later change where the cursor cannot be (Codex re-read 4)', () => {
  // "aaabaa", cursor 5: backspace (b's neighbour), report 4; backspace over "b", report 3; forward delete, no report.
  const { j, w, tick } = setup('aaabaa');
  w.select({ start: 5, end: 5 });
  tick(1000);
  w.commit();
  w.change('aaaba'); tick(40); w.select({ start: 4, end: 4 }); tick(10); w.commit();
  tick(2); w.change('aaaa'); tick(41); w.select({ start: 3, end: 3 }); tick(6); w.change('aaa'); tick(2); w.commit();
  tick(50); w.commit(); tick(100); w.commit();
  expect(j.saved.map(e => e.at)).toEqual([4, 3, 3]);
});

test('two cursor reports that both come before their changes each find their own (Codex re-read 4)', () => {
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 1, end: 1 });
  tick(1000);
  w.commit();
  w.select({ start: 2, end: 2 }); tick(5); w.select({ start: 3, end: 3 }); tick(5); w.change('aaaaa'); tick(5); w.change('aaaaaa');
  tick(200);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([1, 2]);
});

test("leaving waits for the last change's cursor report instead of guessing (Codex re-read 4)", () => {
  // "aaaa", cursor 2, backspace; Done is tapped 10 ms later, the cursor report (1) arrives at 20 ms.
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 2, end: 2 });
  tick(1000);
  w.commit();
  w.change('aaa');
  tick(10);
  const wait = w.settleIn();
  expect(wait).toBeGreaterThan(0);
  tick(10);
  w.select({ start: 1, end: 1 });
  tick(wait - 10);
  expect(w.settleIn()).toBe(0);
  w.commit(true);
  expect(j.saved.map(e => e.at)).toEqual([1]);
});

test('an autocorrect that rewrites a letter it keeps still gets its own cursor report (Codex re-read 5)', () => {
  // "aababbb", cursor 4: the "a" before the cursor becomes "bba" (report 6), then again (report 8, just before it).
  const { j, w, tick } = setup('aababbb');
  w.select({ start: 4, end: 4 });
  tick(1000);
  w.commit();
  w.change('aabbbabbb'); tick(2); w.select({ start: 6, end: 6 }); tick(37); w.select({ start: 8, end: 8 }); tick(2);
  w.change('aabbbbbabbb');
  tick(200);
  w.commit();
  expect(j.saved.map(e => e.at)).toEqual([3, 5]);
  expect(j.saved.reduce(apply, 'aababbb')).toBe('aabbbbbabbb');
});

test('typing while Done waits makes it wait again, and both changes keep their own reports (Codex re-read 5)', () => {
  // "aaaa", cursor 3: backspace, Done at 10 ms, report 2 at 20, another backspace at 40, report 1 at 60.
  const { j, w, tick } = setup('aaaa');
  w.select({ start: 3, end: 3 });
  tick(1000);
  w.commit();
  w.change('aaa'); tick(20); w.select({ start: 2, end: 2 }); tick(20); w.change('aa');
  tick(11);
  expect(w.settleIn()).toBeGreaterThan(0); // the screen's wait loop asks again here and keeps waiting
  tick(9); w.select({ start: 1, end: 1 });
  tick(w.settleIn());
  w.commit(true);
  expect(j.saved.map(e => e.at)).toEqual([2, 1]);
});

test('matching stays fast in a long text with fast typing', () => {
  const { j, w, tick } = setup('a'.repeat(10000));
  w.select({ start: 0, end: 0 });
  tick(1000);
  w.commit();
  let s = 'a'.repeat(10000);
  const t0 = performance.now();
  for (let i = 1; i <= 200; i++) { tick(39); s += 'a'; w.change(s); tick(1); w.select({ start: i, end: i }); w.commit(); }
  tick(100);
  w.commit();
  expect(performance.now() - t0).toBeLessThan(2000);
  expect(j.saved.map(e => e.at)).toEqual([...Array(200).keys()]);
});

test('simulated fast typing: reports overlap the next change and still land on their own change', () => {
  // Actions 5-80 ms apart (a held key, autocorrect), each cursor report up to 10 ms after its change or 5 ms before, so a
  // report sometimes arrives after the next change. (Much longer lags make some sequences truly ambiguous: a report
  // 20 ms late fits its own change and the next one equally well.) Reports keep the order of their changes, as the phone sends them.
  const rnd = random(11);
  let edits = 0;
  let wrong = 0;
  let ties = 0;
  let first = '';
  for (let run = 0; run < 3000; run++) {
    let now = 1000;
    const j = journal();
    const w = new Writer(new Recorder('', -Infinity, () => now), (e, t) => j.save(e, t), undefined, () => now);
    type E = { at: number; seq: number; go: () => void };
    const evs: E[] = [];
    let text = '';
    let cur = 0;
    let t = 1000;
    let lastReport = 0;
    const truth: number[] = [];
    for (let step = 0; step < 40; step++) {
      t += 5 + Math.floor(rnd() * 75);
      const r = rnd();
      let next = text;
      let at = cur;
      let report = true;
      if (r < 0.1 && text.length) {
        cur = Math.floor(rnd() * (text.length + 1));
        const sel = { start: cur, end: cur };
        t += 60; // a tap is a separate gesture
        lastReport = Math.max(lastReport, t);
        evs.push({ at: t, seq: evs.length, go: () => w.select(sel) });
        t += 60;
        continue;
      }
      if (r < 0.65 || !text.length) { next = text.slice(0, cur) + (rnd() < 0.5 ? 'a' : 'b') + text.slice(cur); at = cur; cur += 1; }
      else if (r < 0.85 && cur > 0) { next = text.slice(0, cur - 1) + text.slice(cur); at = cur - 1; cur -= 1; }
      else if (cur < text.length) { next = text.slice(0, cur) + text.slice(cur + 1); at = cur; report = false; }
      else continue;
      truth.push(at);
      text = next;
      const n = next;
      evs.push({ at: t, seq: evs.length, go: () => w.change(n) });
      if (report) {
        const sel = { start: cur, end: cur };
        const rt = Math.max(lastReport, t + Math.floor(rnd() * 16) - 5);
        lastReport = rt;
        evs.push({ at: rt, seq: evs.length, go: () => w.select(sel) });
      }
    }
    evs.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const log: string[] = [];
    const _sel = w.select.bind(w); const _ch = w.change.bind(w);
    w.select = s => { log.push(`${now} sel ${s.end}`); _sel(s); };
    w.change = n => { log.push(`${now} txt ${n}`); _ch(n); };
    for (const e of evs) { now = e.at; e.go(); if (rnd() < 0.3) { log.push(`${now} commit`); w.commit(); } }
    now += 200;
    w.commit();
    expect(j.rebuilt()).toBe(text);
    const got = j.saved.map(e => e.at);
    edits += truth.length;
    const bad = differs(truth, j.saved, log.filter(l => l.includes(' sel ')).map(l => ({ at: +l.split(' ')[0], pos: +l.split(' ')[2] })));
    ties += truth.filter((a, k) => got[k] !== a).length - bad;
    if (bad) { wrong += bad; if (process.env.SHOWALL) { const k = truth.findIndex((x, i) => got[i] !== x); const ch = log.filter(l => l.includes(' txt ')); const at = ch[k].split(' ')[0]; console.log(`run ${run} edit ${k} want ${truth[k]} got ${got[k]}: ${log.filter(l => Math.abs(+l.split(' ')[0] - +at) < 70).join(' | ')}`); } if (!first) first = `run ${run}: ${JSON.stringify(log)}
want ${truth}
got  ${got}`; }
  }
  console.log(`fast typing: ${wrong} of ${edits} edits placed differently, ${ties} more in true ties`);
  if (wrong) console.log(first);
  expect(wrong).toBe(0);
});
