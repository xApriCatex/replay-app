"""Second line against blank screens: checks the robot run's screenshots (App Pipeline/PLAYBOOK-qa.md).

    python3 check_shots.py <folder with the .png screenshots>

Replay shows no photos, so what is measured is ink: the share of pixels that differ clearly from the
screen's own background colour. A screen that drew nothing (white, black or the splash colour) has almost none;
every real Replay screen has text and cards. Prints every value; fails when an expected screenshot is missing
or a screen is below the floor.
"""
import re
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

# A blank or splash-only screen is below 0.005; the sparsest real screen, an entry of two words with one line of
# notice (10-history-off), measured 0.013 on the first Codemagic run (2026-11-18).
FLOOR = 0.008
# Every screenshot a flow takes is expected, read from the flows themselves, so the list cannot go stale when a flow
# changes (Codex re-judge 5: a hand-kept list still required a screenshot no flow took any more).
FLOWS = Path(__file__).resolve().parent / 'flows'
EXPECTED = sorted({m for f in FLOWS.glob('*.yaml') for m in re.findall(r'takeScreenshot:\s*(\S+)', f.read_text())})
assert len(EXPECTED) >= 18, f'only {len(EXPECTED)} screenshots found in {FLOWS}'


def ink(path):
    im = Image.open(path).convert('RGB')
    im.thumbnail((300, 650))
    px = list(getattr(im, "get_flattened_data", im.getdata)())
    bg = Counter(px).most_common(1)[0][0]
    far = sum(1 for p in px if abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2]) > 60)
    return far / len(px)


# The text card's band of the screen, as shares of the height, and how much of it must change between "I am" and the
# whole sentence: one 19 pt line of text in the band is about 1%; the caret alone is far below 0.1%. Set from first
# principles (2026-11-18); the printed value calibrates it on the next run.
BAND = (0.08, 0.32)
TEXT_FLOOR = 0.002


def differ(a, b):
    ims = []
    for p in (a, b):
        im = Image.open(p).convert('RGB')
        w, h = im.size
        im = im.crop((0, int(h * BAND[0]), w, int(h * BAND[1])))
        im.thumbnail((400, 400))
        ims.append(list(getattr(im, "get_flattened_data", im.getdata)()))
    x, y = ims
    n = min(len(x), len(y))
    return sum(1 for p, q in zip(x[:n], y[:n]) if abs(p[0] - q[0]) + abs(p[1] - q[1]) + abs(p[2] - q[2]) > 60) / n


def main():
    folder = Path(sys.argv[1])
    found = {p.stem: p for p in folder.rglob('*.png')}
    bad = []
    for name in EXPECTED:
        if name not in found:
            print(f'{name:26} MISSING')
            bad.append(f'{name}: no screenshot')
            continue
        share = ink(found[name])
        verdict = 'ok' if share >= FLOOR else f'BELOW {FLOOR:.2f}'
        print(f'{name:26} {share:.3f} {verdict}')
        if share < FLOOR:
            bad.append(f'{name}: ink {share:.3f}, needs {FLOOR:.2f} (blank screen?)')
    # The replay's text itself must be drawn, not only the controls round it (the robot reads the text from a label,
    # which says it even if nothing is painted). Between the long pause ("I am") and the end (the whole sentence) the
    # text card, the upper part of the screen below the clock bar, must change visibly.
    if '05-replay-pause' in found and '06-replay-end' in found:
        share = differ(found['05-replay-pause'], found['06-replay-end'])
        verdict = 'ok' if share >= TEXT_FLOOR else f'BELOW {TEXT_FLOOR}'
        print(f'{"replay text drawn (05 vs 06)":26} {share:.4f} {verdict}')
        if share < TEXT_FLOOR:
            bad.append(f'replay text: 05 and 06 differ by {share:.4f} in the text card, needs {TEXT_FLOOR} (text not drawn?)')
    if bad:
        print('FAILED: ' + '; '.join(bad))
        sys.exit(1)
    print('Every expected screen was drawn.')


if __name__ == '__main__':
    main()
