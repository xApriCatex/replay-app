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

// On iOS the robot's eraseText removed more than asked: whole words, once the delete key sped up (run 16: 12 asked,
// 20 gone; run 15: two in a row emptied the entry). Deletes are single Backspace presses. And its sideways swipe from
// the slider stops at 90% of the screen, short of the end (run 16), so the slider is dragged by coordinates.
test.each(files.map(f => [path.relative(root, f), f]))('%s uses neither eraseText nor a direction swipe on the slider', (_name, f) => {
  const text = fs.readFileSync(f, 'utf8');
  expect(text).not.toMatch(/eraseText/);
  expect(text).not.toMatch(/from:\s*\n\s*id: "scrubber"\s*\n\s*direction:/);
});

test('the reader catches the kind of slip that cost run 15', () => {
  expect(() => yaml.loadAll("a: b\n---\n- evalScript: ${console.log('away: clock ' + x)}\n")).toThrow();
});
