"""The app's own log must never hold what was written (Codex reviews 1-3).

    python3 scan_log.py <app.log> <word>...    fails if the log holds any of them
    python3 scan_log.py --selftest             proves the scan catches each kind of leak and passes a clean log

Three kinds of leak are looked for:
  - the word itself, or for a single word any 6-letter stretch of it (a half-typed word);
  - the word logged one key at a time ("key=g", "key=l", ...): the single letters standing alone on the log's lines,
    read in order, spell the word (only the whole word is looked for there, since single letters are common);
  - a phrase of ordinary words is searched whole (and one key at a time without its spaces).
"""
import re
import sys

LONE = re.compile(r'(?<![A-Za-z])([A-Za-z])(?![A-Za-z])')


def scan(lines, words):
    text = '\n'.join(lines)
    # every letter that stands alone on a line, in order: what a log of single keys leaves behind
    lone = ''.join(m.group(1) for line in lines for m in LONE.finditer(line))
    found = []
    for w in words:
        parts = [w] if ' ' in w or len(w) <= 6 else [w[i:i + 6] for i in range(len(w) - 5)]
        hit = next((p for p in parts if p in text), None)
        if hit:
            found.append(f'"{hit}" (from "{w}")')
            continue
        if w.replace(' ', '') in lone:
            found.append(f'"{w}" one key at a time')
    return found


def selftest():
    noise = [f'2026-11-18 04:{i % 60:02d}:00 Replay[123:456] [com.apple.UIKit] layout pass {i} done in 3 ms'
             for i in range(2000)]
    words = ['glumvortex', 'xqzwvy', 'Saved later']
    cases = {
        'clean': (noise, False),
        'whole word': (noise + ['text: I am glumvortex'], True),
        'half-typed word': (noise + ['draft: I am glumvor'], True),
        'one key at a time': (noise[:500] + [f'Replay key={c}' for c in 'glumvortex'] + noise[500:], True),
        'one key at a time, mixed with noise': (
            [x for c in 'xqzwvy' for x in (f'onKeyPress "{c}"', noise[0])], True),
        'a phrase, one key at a time': ([f'key {c}' for c in 'Saved later' if c != ' '], True),
        'part of a phrase only': (noise + ['Saved 3 files'], False),
    }
    bad = []
    for name, (lines, leaks) in cases.items():
        got = bool(scan(lines, words))
        if got != leaks:
            bad.append(f'{name}: {"caught" if got else "missed"}')
    if bad:
        print('FAILED: the log scan itself is wrong: ' + '; '.join(bad))
        return 1
    print(f'Log scan self-test: all {len(cases)} sample logs judged right (ok)')
    return 0


def main():
    if sys.argv[1:] == ['--selftest']:
        return selftest()
    path, *words = sys.argv[1:]
    with open(path, encoding='utf-8', errors='replace') as f:
        lines = f.read().splitlines()
    found = scan(lines, words)
    if found:
        print("FAILED: the app's log holds " + ', '.join(found))
        return 1
    print(f"App log: {len(lines)} lines, none with the words written in the run, part of one, or one typed key by key (ok)")
    return 0


if __name__ == '__main__':
    sys.exit(main())
