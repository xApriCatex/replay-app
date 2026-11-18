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
// (run 16's over-delete was the app's editor losing words, APP-CHECKLIST 43au, but eraseText's count was never sure).
// And its sideways swipe from the slider stops at 90% of the screen, short of the end (run 16), so the slider is
// dragged by coordinates.
test.each(files.map(f => [path.relative(root, f), f]))('%s uses neither eraseText nor a direction swipe on the slider', (_name, f) => {
  const text = fs.readFileSync(f, 'utf8');
  expect(text).not.toMatch(/eraseText/);
  expect(text).not.toMatch(/from:\s*\n\s*id: "scrubber"\s*\n\s*direction:/);
});

// A tap the robot thinks changed nothing is tapped again, and two quick taps in a text box select the last word, so
// the next typing replaced it (runs 16-18, flow 05d: "offkept" lost). Every tap into the editor taps once.
test.each(files.map(f => [path.relative(root, f), f]))('%s taps into the editor only once', (_name, f) => {
  const text = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const taps = text.match(/- tapOn:\n(?: {4}.*\n)*/g) ?? [];  for (const t of taps.filter(x => /id: "editor"/.test(x))) expect(t).toMatch(/retryTapIfNoChange: false/);
});

// The keyboard corrected the robot's made-up words away (runs 16-19, 05d: "offkept" gone, "off kept" offered), so the
// robot's simulator starts with spell check, autocorrect and predictions off.
test('the robot run turns the keyboard corrections off before the phone starts', () => {
  const run = fs.readFileSync(path.join(root, 'run.sh'), 'utf8');
  for (const k of ['KeyboardAutocorrection', 'KeyboardCheckSpelling', 'KeyboardPrediction']) expect(run).toContain(k);
  expect(run.indexOf('KeyboardAutocorrection')).toBeLessThan(run.indexOf('xcrun simctl boot'));
});

test('the reader catches the kind of slip that cost run 15', () => {
  expect(() => yaml.loadAll("a: b\n---\n- evalScript: ${console.log('away: clock ' + x)}\n")).toThrow();
});
