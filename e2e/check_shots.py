"""Second line against blank screens: checks the robot run's screenshots (App Pipeline/PLAYBOOK-qa.md).

    python3 check_shots.py <folder with the .png screenshots>

Replay shows no photos, so what is measured is ink: the share of pixels that differ clearly from the
screen's own background colour. A screen that drew nothing (white, black or the splash colour) has almost none;
every real Replay screen has text and cards. Prints every value; fails when an expected screenshot is missing
or a screen is below the floor.
"""
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

# A blank or splash-only screen is below 0.005; the sparsest real screen, an entry of two words with one line of
# notice (10-history-off), measured 0.013 on the first Codemagic run (2026-11-18).
FLOOR = 0.008
EXPECTED = ['01-consent', '02-empty-journal', '03-writing', '04-entry', '05-replay-pause', '06-replay-end', '07-replay-step-back',
            '08-marks', '09-details', '10-history-off', '11-ask', '12-after-relaunch', '13-after-delete-everything']


def ink(path):
    im = Image.open(path).convert('RGB')
    im.thumbnail((300, 650))
    px = list(getattr(im, "get_flattened_data", im.getdata)())
    bg = Counter(px).most_common(1)[0][0]
    far = sum(1 for p in px if abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2]) > 60)
    return far / len(px)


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
    if bad:
        print('FAILED: ' + '; '.join(bad))
        sys.exit(1)
    print('Every expected screen was drawn.')


if __name__ == '__main__':
    main()
