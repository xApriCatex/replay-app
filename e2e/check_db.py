"""Reads the app's own journal file after a robot flow: the screen saying something is not proof it was stored.

    python3 check_db.py <journal.db> rebuild            every kept history replays exactly into the saved text
    python3 check_db.py <journal.db> sql "<query>" "<expected rows joined with ;>"
    python3 check_db.py <journal.db> absent <word>...   no trace of these words in the file or its logs on disk
    python3 check_db.py <journal.db> deleted <word>     the word was deleted along the way in some kept history
    python3 check_db.py <journal.db> states <text>...   some kept history passes through these texts, in this order

Positions in the stored edits are JavaScript (UTF-16) units, so the rebuild works in UTF-16 too.
"""
import sqlite3
import sys
import time
from pathlib import Path


def u16(s):
    return s.encode('utf-16-le')


def replay(base, edits, bad, id_):
    """Every text the history passes through, checked the way the app checks it (it refuses an edit that does not fit)."""
    cur = u16(base)
    out = [cur]
    last_t = None
    for i, (seq, t, at, rm, ins) in enumerate(edits):
        if seq != i:
            bad.append(f'{id_}: edit numbers jump at {i} ({seq})')
            return None
        if last_t is not None and t <= last_t:
            bad.append(f'{id_}: edit {i} is not later than the one before ({t} <= {last_t})')
            return None
        last_t = t
        if not isinstance(at, int) or at < 0 or at * 2 > len(cur):
            bad.append(f'{id_}: edit {i} starts at {at!r}, outside the text ({len(cur) // 2} units)')
            return None
        a, r = at * 2, u16(rm)
        if cur[a:a + len(r)] != r:
            bad.append(f'{id_}: edit {i} does not fit the text at {at}')
            return None
        cur = cur[:a] + u16(ins) + cur[a + len(r):]
        out.append(cur)
    return out


def histories(con):
    for id_, text, base, count, history in con.execute('select id, text, base, edits, history from entries').fetchall():
        edits = con.execute('select seq, t, at, rm, ins from edits where entry = ? order by seq', (id_,)).fetchall()
        yield id_, text, base, count, history, edits


def states(con, want):
    bad = []
    for id_, text, base, count, history, edits in histories(con):
        if not history:
            continue
        seen = replay(base, edits, bad, id_)
        if not seen:
            continue
        k = 0
        for s in seen:
            if k < len(want) and s == u16(want[k]):
                k += 1
        if k == len(want):
            print(f'Database: {id_} passes through ' + ' -> '.join(repr(w) for w in want) + ' (ok)')
            return 0
    print('FAILED: no kept history passes through ' + ' -> '.join(repr(w) for w in want) + ('; ' + '; '.join(bad) if bad else ''))
    return 1


def rebuild(con):
    bad = []
    kept = 0
    for id_, text, base, count, history, edits in histories(con):
        if not history:
            if edits:
                bad.append(f'{id_}: history is off but {len(edits)} edits are still stored')
            continue
        kept += 1
        if len(edits) != count:
            bad.append(f'{id_}: entry says {count} edits, {len(edits)} stored')
        seen = replay(base, edits, bad, id_)
        if seen is None:
            continue
        cur = seen[-1]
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
    if cmd == 'states':
        return states(con, args)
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
        # A word deleted key by key is several edits: backspaces remove its letters last first, forward deletes first
        # first. Joins each unbroken run of deletions back into the stretch of text it removed.
        runs, run, start, entry = [], '', None, None
        for e, at, rm, ins in con.execute('select entry, at, rm, ins from edits order by entry, seq'):
            pure = bool(rm) and not ins
            joined = pure and e == entry and start is not None
            if joined and at + len(u16(rm)) // 2 == start:
                run, start = rm + run, at  # backspace: the letter before the last one removed
            elif joined and at == start:
                run += rm  # forward delete: the letter after
            else:
                runs.append(run)
                run, start = (rm, at) if pure else ('', None)
                if not pure:
                    runs.append(rm)  # a replacement removes its stretch in one edit
            entry = e
        runs.append(run)
        ok = any(word in r for r in runs)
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
