"""Reads the app's own journal file after a robot flow: the screen saying something is not proof it was stored.

    python3 check_db.py <journal.db> rebuild            every kept history replays exactly into the saved text
    python3 check_db.py <journal.db> sql "<query>" "<expected rows joined with ;>"
    python3 check_db.py <journal.db> absent <word>...   no trace of these words in the file or its logs on disk
    python3 check_db.py <journal.db> deleted <word>     the word was deleted along the way in some kept history

Positions in the stored edits are JavaScript (UTF-16) units, so the rebuild works in UTF-16 too.
"""
import sqlite3
import sys
import time
from pathlib import Path


def u16(s):
    return s.encode('utf-16-le')


def rebuild(con):
    bad = []
    rows = con.execute('select id, text, base, edits, history from entries').fetchall()
    kept = 0
    for id_, text, base, count, history in rows:
        edits = con.execute('select seq, t, at, rm, ins from edits where entry = ? order by seq', (id_,)).fetchall()
        if not history:
            if edits:
                bad.append(f'{id_}: history is off but {len(edits)} edits are still stored')
            continue
        kept += 1
        if len(edits) != count:
            bad.append(f'{id_}: entry says {count} edits, {len(edits)} stored')
        cur = u16(base)
        last_t = None
        for i, (seq, t, at, rm, ins) in enumerate(edits):
            if seq != i:
                bad.append(f'{id_}: edit numbers jump at {i} ({seq})')
                break
            if last_t is not None and t <= last_t:
                bad.append(f'{id_}: edit {i} is not later than the one before ({t} <= {last_t})')
                break
            last_t = t
            a, r = at * 2, u16(rm)
            if cur[a:a + len(r)] != r:
                bad.append(f'{id_}: edit {i} does not fit the text at {at}')
                break
            cur = cur[:a] + u16(ins) + cur[a + len(r):]
        else:
            if cur != u16(text):
                bad.append(f'{id_}: history rebuilds {cur.decode("utf-16-le")!r}, saved text is {text!r}')
                continue
            print(f'  {id_}: {len(edits)} edits rebuild the saved text exactly ({len(text)} characters)')
    if bad:
        print('FAILED: ' + '; '.join(bad))
        return 1
    print(f'Database: every kept history ({kept}) rebuilds its saved text (ok)')
    return 0


def main():
    db, cmd, *args = sys.argv[1:]
    con = sqlite3.connect(f'file:{db}?mode=ro', uri=True)
    if cmd == 'rebuild':
        return rebuild(con)
    if cmd == 'sql':
        query, want = args
        got = ''
        for _ in range(10):  # the app writes straight away, but give it a moment
            got = ''.join('|'.join('' if v is None else str(v) for v in r) + ';' for r in con.execute(query))
            if got == want:
                print(f'Database: {query} (ok: {got})')
                return 0
            time.sleep(2)
        print(f"FAILED: {query}: got '{got}', needed '{want}'")
        return 1
    if cmd == 'deleted':
        word = args[0]
        rm = ''.join(r[0] for r in con.execute('select rm from edits order by entry, seq'))
        ok = word in rm
        print(f'Database: "{word}" was deleted along the way and kept in the history' + (' (ok)' if ok else ': FAILED, not found'))
        return 0 if ok else 1
    if cmd == 'absent':
        con.close()
        files = [p for p in Path(db).parent.iterdir() if p.name.startswith(Path(db).name)]
        bad = []
        for p in files:
            data = p.read_bytes()
            for w in args:
                if w.encode() in data or u16(w) in data:
                    bad.append(f'{w} in {p.name}')
        if bad:
            print('FAILED: words that should be gone are still on disk: ' + ', '.join(bad))
            return 1
        print(f'Files: no trace of {", ".join(args)} in {", ".join(p.name for p in files)} (ok)')
        return 0
    print(f'unknown command {cmd}')
    return 2


if __name__ == '__main__':
    sys.exit(main())
