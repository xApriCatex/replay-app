// Checklist rules 43bw-43dh run over Replay (2026-11-25): each test here failed on the code before its fix.
import { DARK, LIGHT, type Palette } from '../../theme';
import { createEntry, getEntry, isBlank, listEntries, loadEdits, openDb, recordEdit } from '../journal';
import { span } from '../replay';
import { nodeDb, tempFile } from '../../testing/nodeDb';

describe('43ca: a length of time is rounded once', () => {
  test('1 min 29.6 s is "1 min", not rounded to 90 s and then up to 2 min', () => {
    expect(span(89_600)).toBe('1 min');
    expect(span(149_600)).toBe('2 min');
  });
  test('the units still roll over at their edges', () => {
    expect(span(59_400)).toBe('59 s');
    expect(span(59_600)).toBe('1 min');
    expect(span(59.6 * 60_000)).toBe('1 h');
    expect(span(48 * 3600_000)).toBe('2 days');
  });
});

describe('43cq: an entry of only spaces is not an entry', () => {
  test('spaces and new lines alone count as blank', () => {
    expect(isBlank({ text: '  \n\t ', edits: 0 })).toBe(true);
    expect(isBlank({ text: '  \n\t ', edits: 3 })).toBe(false); // its writing history is kept (B06)
    expect(isBlank({ text: ' a ', edits: 0 })).toBe(false);
  });
  test('the list preview starts at the first written line, however far down it is', () => {
    const db = nodeDb(tempFile());
    openDb(db);
    const id = createEntry(false);
    const text = `${'\n'.repeat(250)}   Dear diary`;
    recordEdit(id, { t: 1, at: 0, rm: '', ins: text }, text);
    expect(listEntries()[0].first.trim()).toBe('Dear diary');
    db.close();
  });
});

describe('43dg: a new edit takes the number after the largest one stored, never the count', () => {
  test('an edit count that fell behind the stored edits does not stop every later save', () => {
    const db = nodeDb(tempFile());
    openDb(db);
    const id = createEntry(true);
    recordEdit(id, { t: 1, at: 0, rm: '', ins: 'a' }, 'a');
    recordEdit(id, { t: 2, at: 1, rm: '', ins: 'b' }, 'ab');
    db.runSync('UPDATE entries SET edits = 1 WHERE id = ?', [id]);
    expect(() => recordEdit(id, { t: 3, at: 2, rm: '', ins: 'c' }, 'abc')).not.toThrow();
    expect(getEntry(id)!.text).toBe('abc');
    expect(loadEdits(id).map(e => e.ins).join('')).toBe('abc');
    db.close();
  });
});

describe('43da: every text colour reaches 4.5:1 on every background, in both looks', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const texts: (keyof Palette)[] = ['text', 'muted', 'faint', 'ghost', 'mark', 'link', 'danger'];
  const grounds: (keyof Palette)[] = ['bg', 'card', 'cardHigh'];
  for (const [name, p] of [['light', LIGHT], ['dark', DARK]] as const) {
    test(name, () => {
      const low: string[] = [];
      for (const t of texts) for (const g of grounds) {
        const r = ratio(p[t] as string, p[g] as string);
        if (r < 4.5) low.push(`${t} on ${g}: ${r.toFixed(2)}`);
      }
      if (ratio(p.accentText, p.accent) < 4.5) low.push('accentText on accent');
      expect(low).toEqual([]);
    });
  }
});
