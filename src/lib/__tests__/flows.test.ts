// Every robot flow must read as YAML before it goes to the Mac: one flow that could not be read cost a whole robot run
// (run 15: a colon inside a plain value). js-yaml reads the same way as the robot's own reader on these files.
import fs from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { loadAll: (text: string) => unknown[] };

const root = path.join(__dirname, '../../../e2e');
const files = ['flows', 'sub'].flatMap(d =>
  fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.yaml')).map(f => path.join(root, d, f)));

test('there are robot flows to check', () => {
  expect(files.length).toBeGreaterThan(15);
});

test.each(files.map(f => [path.relative(root, f), f]))('%s reads as YAML', (_name, f) => {
  const docs = yaml.loadAll(fs.readFileSync(f, 'utf8'));
  expect(docs.length).toBe(2);
});

// Robot deletes are single Backspace presses, so a delete removes exactly the keys asked and its count reads plainly
// (run 16's over-delete was a tap selecting a word, APP-CHECKLIST 43au, but eraseText's count was never sure).
// And its sideways swipe from the slider stops at 90% of the screen, short of the end (run 16), so the slider is
// dragged by coordinates.
test.each(files.map(f => [path.relative(root, f), f]))('%s uses neither eraseText nor a direction swipe on the slider', (_name, f) => {
  const text = fs.readFileSync(f, 'utf8');
  expect(text).not.toMatch(/eraseText/);
  expect(text).not.toMatch(/from:\s*\n\s*id: "scrubber"\s*\n\s*direction:/);
});

// A tap the robot thinks changed nothing is tapped again, and two quick taps in a text box select the last word, so
// the next typing replaced it (runs 16-18, flow 05d: "offkept" lost). Every tap into the editor taps once.
// The flow's commands in the order they run, nested ones (repeat, retry, runFlow commands) included, read from the
// parsed YAML so no way of writing a command can slip past these checks (Codex re-judge 6: `- tapOn: { id: editor }`).
type Cmd = Record<string, unknown>;
function commands(list: unknown): Cmd[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap(c => {
    if (!c || typeof c !== 'object') return [];
    const body = Object.values(c as Cmd)[0];
    const inner = body && typeof body === 'object' ? (body as Cmd).commands : undefined;
    return [c as Cmd, ...commands(inner)];
  });
}
const isEditor = (v: unknown) => !!v && typeof v === 'object' && (v as Cmd).id === 'editor';
const flowCommands = (f: string) => commands(yaml.loadAll(fs.readFileSync(f, 'utf8'))[1]);

test.each(files.map(f => [path.relative(root, f), f]))('%s taps into the editor only once', (_name, f) => {
  for (const c of flowCommands(f)) if (isEditor(c.tapOn)) expect((c.tapOn as Cmd).retryTapIfNoChange).toBe(false);
});

// A tap into the editor while it already has the keyboard selected the word under it, so the typing replaced it
// (build 20, 05d: "All ok  zorbleplink"). The editor is tapped only right after it opens, never again on that screen
// (a flow that carries on in an editor the last flow left open taps once at its start: 05c).
test.each(files.map(f => [path.relative(root, f), f]))('%s taps the editor only when it has just opened', (_name, f) => {
  let opened = true;
  flowCommands(f).forEach((c, i) => {
    const w = c.extendedWaitUntil as Cmd | undefined;
    if (w && isEditor(w.visible)) opened = true;
    if (isEditor(c.tapOn)) {
      expect(`${path.basename(f)} command ${i + 1}: ${opened ? 'ok' : 'editor tapped again'}`).toMatch(/ok$/);
      opened = false;
    }
  });
});

test('the tap checks see a tap however it is written', () => {
  const taps = commands(yaml.loadAll('appId: a\n---\n- tapOn: { id: editor }\n- repeat:\n    times: 2\n    commands:\n      - tapOn: {id: "editor", retryTapIfNoChange: false}\n')[1]);
  expect(taps.filter(c => isEditor(c.tapOn))).toHaveLength(2);
});

// A tap inside anything that can run its commands more than once (repeat, retry) is two taps when it repeats, and
// a tapOn with its own repeat count is too (Codex re-judge 7, #8): no editor tap may sit in either.
function repeatedEditorTaps(list: unknown, inLoop = false): number {
  if (!Array.isArray(list)) return 0;
  return list.reduce((n: number, c) => {
    if (!c || typeof c !== 'object') return n;
    const [name, body] = Object.entries(c as Cmd)[0] ?? [];
    const b = body && typeof body === 'object' ? (body as Cmd) : undefined;
    if (name === 'tapOn' && isEditor(b) && (inLoop || (b?.repeat !== undefined && Number(b.repeat) !== 1))) n += 1;
    return n + repeatedEditorTaps(b?.commands, inLoop || name === 'repeat' || name === 'retry');
  }, 0);
}

test.each(files.map(f => [path.relative(root, f), f]))('%s has no editor tap that can run twice', (_name, f) => {
  expect(repeatedEditorTaps(yaml.loadAll(fs.readFileSync(f, 'utf8'))[1])).toBe(0);
});

test('the repeat check sees a tap in a repeat block and a tap with its own count', () => {
  const flow = (s: string) => yaml.loadAll('appId: a\n---\n' + s)[1];
  expect(repeatedEditorTaps(flow('- repeat:\n    times: 2\n    commands:\n      - tapOn: { id: editor }\n'))).toBe(1);
  expect(repeatedEditorTaps(flow('- retry:\n    commands:\n      - tapOn: { id: editor }\n'))).toBe(1);
  expect(repeatedEditorTaps(flow('- tapOn: { id: editor, repeat: 2 }\n'))).toBe(1);
  expect(repeatedEditorTaps(flow('- tapOn: { id: editor, retryTapIfNoChange: false }\n'))).toBe(0);
});

// Maestro closes the app through XCTest, which can fail and take its driver down mid-flow (run 46725054448, 05c on
// both phones). The app is closed from the Mac (sub/stop.yaml, e2e/stopper.py): no flow uses stopApp or killApp, and
// every launchApp says stopApp: false (its default closes through XCTest too). APP-CHECKLIST 43ge.
// A bare command (`- stopApp`) is a plain string in YAML, so it is read here as { stopApp: null }.
function allCommands(list: unknown): Cmd[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap(c => {
    if (typeof c === 'string') return [{ [c]: null } as Cmd];
    if (!c || typeof c !== 'object') return [];
    const body = Object.values(c as Cmd)[0];
    const inner = body && typeof body === 'object' ? (body as Cmd).commands : undefined;
    return [c as Cmd, ...allCommands(inner)];
  });
}
const closesThroughMaestro = (list: unknown) => allCommands(list).filter(c =>
  'stopApp' in c || 'killApp' in c || ('launchApp' in c && (c.launchApp as Cmd | null)?.stopApp !== false)).length;

test.each(files.map(f => [path.relative(root, f), f]))('%s never closes the app through Maestro', (_name, f) => {
  expect(closesThroughMaestro(yaml.loadAll(fs.readFileSync(f, 'utf8'))[1])).toBe(0);
});

test('the close check sees a bare stopApp, a killApp, and a launchApp that closes by default', () => {
  const flow = (t: string) => yaml.loadAll('appId: a\n---\n' + t)[1];
  expect(closesThroughMaestro(flow('- stopApp\n'))).toBe(1);
  expect(closesThroughMaestro(flow('- killApp\n'))).toBe(1);
  expect(closesThroughMaestro(flow('- launchApp\n'))).toBe(1);
  expect(closesThroughMaestro(flow('- launchApp:\n    clearState: true\n'))).toBe(1);
  expect(closesThroughMaestro(flow('- repeat:\n    times: 1\n    commands:\n      - stopApp\n'))).toBe(1);
  expect(closesThroughMaestro(flow('- launchApp:\n    stopApp: false\n'))).toBe(0);
});

// Kept as robot hygiene though it was not the cause of 05d (43au): the
// robot's simulator starts with spell check, autocorrect and predictions off.
test('the robot run turns the keyboard corrections off before the phone starts', () => {
  const run = fs.readFileSync(path.join(root, 'run.sh'), 'utf8');
  for (const k of ['KeyboardAutocorrection', 'KeyboardCheckSpelling', 'KeyboardPrediction']) expect(run).toContain(k);
  expect(run.indexOf('KeyboardAutocorrection')).toBeLessThan(run.indexOf('xcrun simctl boot'));
});

// The robot's taps and clock readings are slow (a tap took 8.8 s in build 21), so the seeded replay 03b plays at 4x
// must last at least 40 s of real time: at 23 s it ran to its end before the pause tap (APP-CHECKLIST 43av).
test('the seeded replay is long enough for the robot at 4x', () => {
  const run = fs.readFileSync(path.join(root, 'run.sh'), 'utf8');
  const m = run.match(/\* (\d+)\)\[:(\d+)\]\)"\)"/);
  expect(m).not.toBeNull();
  const keys = Math.min(Number(m![2]), 'Steady seeded line, '.length * Number(m![1]));
  // 40 s for the steps at their slow cloud time, plus up to three stalled clock readings each side (Codex re-judge 6).
  expect(keys * 0.5 / 4).toBeGreaterThanOrEqual(64);
});

test('the reader catches the kind of slip that cost run 15', () => {
  expect(() => yaml.loadAll("a: b\n---\n- evalScript: ${console.log('away: clock ' + x)}\n")).toThrow();
});
