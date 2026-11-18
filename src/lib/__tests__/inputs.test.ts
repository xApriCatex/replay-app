// Every text box is held to the app's own copy of its text (value=), never opened with a start text and left to
// itself (defaultValue=). The left-alone editor went back to its start text whenever the screen was redrawn (turning
// history on), so the next key deleted everything typed since opening: robot runs 16 and 17, flow 05d.
import fs from 'fs';
import path from 'path';

const src = path.join(__dirname, '../..');
const files = (function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? (e.name === '__tests__' ? [] : walk(path.join(d, e.name)))
      : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
})(src);

test('there is source to check', () => {
  expect(files.some(f => f.includes('write'))).toBe(true);
});

test.each(files.map(f => [path.relative(src, f), f]))('%s opens no text box with a start text left to itself', (_n, f) => {
  expect(fs.readFileSync(f, 'utf8')).not.toMatch(/defaultValue\s*=/);
});
