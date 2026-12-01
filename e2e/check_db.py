"""Reads the app's own journal file after a robot flow: the screen saying something is not proof it was stored.

    python3 check_db.py <journal.db> rebuild            every kept history replays exactly into the saved text
    python3 check_db.py <journal.db> sql "<query>" "<expected rows joined with ;>"
    python3 check_db.py <journal.db> absent <word>...   no trace of these words in the file or its logs on disk
    python3 check_db.py <journal.db> deleted <word>     the word was deleted along the way in some kept history
    python3 check_db.py <journal.db> states <text>...   some kept history passes through these texts, in this order
    python3 check_db.py <journal.db> dump <file>       every field of every entry and edit, kept for later
    python3 check_db.py <journal.db> same <file> [--without <text>...]   all of it unchanged (bar entries deleted on purpose)

    python3 check_db.py <journal.db> seed <text> <ms> <snapshot.json>  (app stopped) adds an entry typed one key every <ms>, history kept
    python3 check_db.py <journal.db> points <text> <fraction>...   where its replay stands at those shares of its length
    python3 check_db.py <journal.db> unseed <text> <snapshot.json>     (app stopped) removes it again, and checks it was untouched

Positions in the stored edits are JavaScript (UTF-16) units, so the rebuild works in UTF-16 too.
"""
import json
import sqlite3
import sys
import time
from pathlib import Path


def u16(s):
    return s.encode('utf-16-le')


# The app stores the writer's text escaped, so a NUL character cannot cut it short on the phone (journal.ts enc/dec):
# the escape mark U+E000 is stored as U+E000 U+E001 and NUL as U+E000 U+E002. Everything read here is decoded the same
# way, and words searched on disk are searched in their stored form too (Codex re-read 2026-11-24, 14).
ESC, ESC_ESC, ESC_NUL = chr(0xE000), chr(0xE001), chr(0xE002)


def dec(s):
    if not isinstance(s, str) or ESC not in s:
        return s
    out, i = [], 0
    while i < len(s):
        if s[i] == ESC and i + 1 < len(s) and s[i + 1] in (ESC_ESC, ESC_NUL):
            out.append(ESC if s[i + 1] == ESC_ESC else chr(0))
            i += 2
        else:
            out.append(s[i])
            i += 1
    return ''.join(out)


def enc(s):
    return s.replace(ESC, ESC + ESC_ESC).replace(chr(0), ESC + ESC_NUL)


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
        edits = [(seq, t, at, dec(rm), dec(ins)) for seq, t, at, rm, ins in
                 con.execute('select seq, t, at, rm, ins from edits where entry = ? order by seq', (id_,)).fetchall()]
        yield id_, dec(text), dec(base), count, history, edits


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
    orphans = con.execute('select count(*), group_concat(distinct entry) from edits '
                          'where entry not in (select id from entries)').fetchone()
    if orphans[0]:
        bad.append(f'{orphans[0]} stored edits belong to no entry ({orphans[1]})')
    if bad:
        print('FAILED: ' + '; '.join(bad))
        return 1
    print(f'Database: every kept history ({kept}) rebuilds its saved text (ok)')
    return 0


# The replay's own rule, written down here from the app's description, not taken from its code: the first key shows
# after a 0.6 s lead-in, each gap of up to 3 s plays at its real length, and the replay ends 1.4 s after the last key.
LEAD_IN, PAUSE_LONG, TAIL = 600, 3000, 1400
SEED_ID = 'robot-seed'
SEED_T0 = 1_700_000_000_000


def seed_rows(text, step):
    return [(SEED_ID, i, SEED_T0 + i * step, i, '', enc(ch)) for i, ch in enumerate(text)]


def seed_snapshot(con):
    """Every column of the seeded entry and of each of its edits, as stored."""
    entry = con.execute('select * from entries where id = ?', (SEED_ID,)).fetchone()
    edits = con.execute('select * from edits where entry = ? order by seq', (SEED_ID,)).fetchall()
    return {'entry': list(entry) if entry else [], 'edits': [list(e) for e in edits]}


def seeded(db, cmd, args):
    """A long replay of known length, so the speeds and the slider can be measured to well under a second (Codex
    re-judge 4: on the robot's own 7 s entry, whole-second clocks let 1.5x, 3x and 6x pass, and the length depended on
    how fast the robot typed)."""
    text = args[0]
    con = sqlite3.connect(db, timeout=10)
    if cmd == 'seed':
        step = int(args[1])
        assert 0 < step <= PAUSE_LONG
        rows = seed_rows(text, step)
        with con:
            con.execute('delete from edits where entry = ?', (SEED_ID,))
            con.execute('delete from entries where id = ?', (SEED_ID,))
            now = int(time.time() * 1000)
            con.execute('insert into entries (id, created, updated, text, history, base, edits, lastT) values (?, ?, ?, ?, 1, ?, ?, ?)',
                        (SEED_ID, now, now, enc(text), '', len(rows), rows[-1][2]))
            con.executemany('insert into edits (entry, seq, t, at, rm, ins) values (?, ?, ?, ?, ?, ?)', rows)
        # Every field as stored, kept outside the app's data: unseed compares against this, not against rules worked out
        # again from what it finds (Codex re-judge 5: halved gaps and changed times passed that way).
        with open(args[2], 'w') as f:
            json.dump(seed_snapshot(con), f)
        print(f'Database: seeded a replay of {len(rows)} keys, one every {step} ms')
        return 0
    if cmd == 'points':
        ts = [r[0] for r in con.execute('select e.t from edits e join entries n on n.id = e.entry where n.text = ? order by e.seq', (enc(text),))]
        if not ts:
            print('FAILED: no seeded entry to measure')
            return 1
        play = [LEAD_IN]
        for a, b in zip(ts, ts[1:]):
            assert b - a <= PAUSE_LONG
            play.append(play[-1] + (b - a))
        dur = play[-1] + TAIL
        out = [str(int(dur))] + [str(sum(1 for x in play if x <= float(f) * dur)) for f in args[1:]]
        print(' '.join(out))
        return 0
    if cmd == 'unseed':
        got = seed_snapshot(con)
        with con:
            con.execute('delete from edits where entry = ?', (SEED_ID,))
            con.execute('delete from entries where id = ?', (SEED_ID,))
        try:
            with open(args[1]) as f:
                want = json.load(f)
        except OSError:
            print('FAILED: no snapshot of the seeded replay to compare with')
            return 1
        if got != want or not want['entry'] or text not in want['entry']:
            bad = [k for k in ('entry', 'edits') if got.get(k) != want.get(k)]
            print(f'FAILED: watching the seeded replay changed it ({", ".join(bad) or "it is not the seeded text"})')
            return 1
        print('Database: the seeded replay was left exactly as seeded, and is removed (ok)')
        return 0


def main():
    db, cmd, *args = sys.argv[1:]
    if cmd in ('seed', 'points', 'unseed'):
        return seeded(db, cmd, args)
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
    if cmd == 'keys':
        # keys <saved text> <step>...: the entry with this text recorded exactly these keys and nothing else, one edit
        # per key, in order (Codex re-judge 6: "every recorded key against an exact list", not only states passed).
        # A step "+abc" types a, b, c one key at a time at the cursor; "-N" presses Backspace N times.
        text, steps = args[0], args[1:]
        want, cur, body = [], 0, ''
        for s in steps:
            if s.startswith('+'):
                for ch in s[1:]:
                    want.append((cur, '', ch))
                    body = body[:cur] + ch + body[cur:]
                    cur += 1
            else:
                for _ in range(int(s[1:])):
                    want.append((cur - 1, body[cur - 1], ''))
                    body = body[:cur - 1] + body[cur:]
                    cur -= 1
        if body != text:
            print(f'FAILED: the steps type {body!r}, not {text!r} (fix the check)')
            return 2
        ids = [r[0] for r in con.execute('select id, text from entries').fetchall() if dec(r[1]) == text]
        if len(ids) != 1:
            print(f'FAILED: {len(ids)} entries hold {text!r}, needed 1')
            return 1
        got = [(at, dec(rm) or '', dec(ins) or '') for at, rm, ins in
               con.execute('select at, rm, ins from edits where entry = ? order by seq', (ids[0],)).fetchall()]
        for i, (g, w) in enumerate(zip(got, want)):
            if g != w:
                print(f'FAILED: key {i + 1} of {len(want)} stored as {g!r}, the robot pressed {w!r}')
                return 1
        if len(got) != len(want):
            extra = got[len(want):len(want) + 3] or want[len(got):len(got) + 3]
            print(f'FAILED: {len(got)} edits stored, the robot pressed {len(want)} keys (first difference: {extra!r})')
            return 1
        print(f'Database: all {len(want)} keys stored exactly as pressed, in order, nothing extra (ok)')
        return 0
    if cmd == 'deleted':
        word = args[0]
        # A word deleted key by key is several edits: backspaces remove its letters last first, forward deletes first
        # first. Joins each unbroken run of deletions back into the stretch of text it removed.
        runs, run, start, entry = [], '', None, None
        for e, at, rm, ins in ((e, a, dec(r), dec(i)) for e, a, r, i in con.execute('select entry, at, rm, ins from edits order by entry, seq')):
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
        # absent [--root <app data folder>] <word>...: the journal's own files always; with --root, every file in the
        # app's data folder too (caches, copies, logs). Short common words ("sad") are searched in the journal's files
        # only, since any large file may hold three letters by chance; that is printed, not skipped silently.
        con.close()
        root = None
        if args[:1] == ['--root']:
            root, args = Path(args[1]), args[2:]
        family = [p for p in Path(db).parent.iterdir() if p.name.startswith(Path(db).name)]
        files = sorted(set(family) | (set(p for p in root.rglob('*') if p.is_file()) if root else set()))
        bad, unread, short = [], [], [w for w in args if len(w) < 6]
        for p in files:
            try:
                data = p.read_bytes()
            except OSError as e:
                unread.append(f'{p.name} ({e.strerror})')
                continue
            for w in args:
                forms = {w, enc(w)}
                if (len(w) >= 6 or p in family) and any(f.encode() in data or u16(f) in data for f in forms):
                    bad.append(f'{w} in {p.relative_to(root) if root and p.is_relative_to(root) else p.name}')
        if unread:
            print('FAILED: could not read ' + ', '.join(unread))
        if bad:
            print('FAILED: words that should be gone are still on disk: ' + ', '.join(bad))
        if bad or unread:
            return 1
        where = f'{len(files)} files in the app\'s data folder' if root else ', '.join(p.name for p in family)
        note = f' ({", ".join(short)} searched in the journal\'s own files only: too short to search everywhere)' if root and short else ''
        print(f'Files: no trace of {", ".join(args)} in {where}{note} (ok)')
        return 0
    if cmd == 'keep':
        # keep <file> [--gone <text>...]: every entry an earlier flow listed in <file> is still here under the same id,
        # with the same creation time and its earlier text still at the start of its text (no flow takes text away),
        # so entries swapped between ids fail; only an entry whose earlier text is named after --gone may be missing.
        # Then writes the entries there now, for the next flow.
        con.close()
        con = sqlite3.connect(f'file:{db}?mode=ro', uri=True)
        now = {r[0]: (str(r[1]), dec(r[2])) for r in con.execute('select id, created, text from entries')}
        f = Path(args[0])
        may_go = args[2:] if args[1:2] == ['--gone'] else []
        before = {}
        if f.exists():
            for line in f.read_text().splitlines():
                if line:
                    i, c, t = json.loads(line)
                    before[i] = (c, t)
        bad = []
        for i, (c, t) in before.items():
            if i not in now:
                if t not in may_go:
                    bad.append(f'{i} ({t[:30]!r}) vanished')
            elif now[i][0] != c:
                bad.append(f'{i} ({t[:30]!r}) changed its creation time {c} -> {now[i][0]}')
            elif not now[i][1].startswith(t):
                bad.append(f'{i} was {t[:30]!r}, now {now[i][1][:30]!r}')
        for t in may_go:
            if t in (x for _, x in now.values()):
                bad.append(f'{t[:30]!r} should be gone and is still here')
        f.write_text(''.join(json.dumps([i, c, t]) + '\n' for i, (c, t) in now.items()))
        if bad:
            print('FAILED: entries changed identity: ' + '; '.join(bad))
            return 1
        print(f'Database: all {len(before) - len(may_go)} earlier entries still here under the same ids, creation times '
              f'and text; {len(now)} now (ok)')
        return 0
    if cmd in ('dump', 'same'):
        # dump <file>: every entry's every field and every stored edit, as they are now. same <file>: all of it is
        # still exactly so (after a Cancel nothing at all may have changed, not only the counts: Codex review 3).
        rows = {'entries': [list(r) for r in con.execute('select * from entries order by id')],
                'edits': [list(r) for r in con.execute('select * from edits order by entry, seq')]}
        f = Path(args[0])
        if cmd == 'dump':
            f.write_text(json.dumps(rows))
            print(f'Database: kept {len(rows["entries"])} entries and {len(rows["edits"])} edits to compare with later')
            return 0
        before = json.loads(f.read_text())
        # same <file> --without <text>...: the entries with these texts were deleted on purpose; they and their edits
        # are left out of the earlier copy, and everything else must still be exactly so (after deleting one entry the
        # others' histories must be untouched, not only still rebuild: Codex re-judge 4).
        drop = args[2:] if args[1:2] == ['--without'] else []
        if drop:
            cols = [d[0] for d in con.execute('select * from entries limit 0').description]
            ids = {r[cols.index('id')] for r in before['entries'] if r[cols.index('text')] in drop}
            if len(ids) != len(drop):
                print(f'FAILED: the earlier copy has {len(ids)} entries with the texts {drop}, needed {len(drop)}')
                return 1
            ecols = [d[0] for d in con.execute('select * from edits limit 0').description]
            before['entries'] = [r for r in before['entries'] if r[cols.index('id')] not in ids]
            before['edits'] = [r for r in before['edits'] if r[ecols.index('entry')] not in ids]
        bad = []
        for table in ('entries', 'edits'):
            a, b = [json.dumps(r) for r in before[table]], [json.dumps(r) for r in rows[table]]
            gone, new = [r for r in a if r not in b], [r for r in b if r not in a]
            if gone or new:
                bad.append(f'{table}: {len(gone)} rows changed or gone, {len(new)} new or changed'
                           + (f' (first gone: {gone[0][:120]})' if gone else ''))
        if bad:
            print('FAILED: the journal changed: ' + '; '.join(bad))
            return 1
        print(f'Database: every field of all {len(rows["entries"])} entries and all {len(rows["edits"])} edits '
              'is exactly as before' + (f' (leaving out {drop})' if drop else '') + ' (ok)')
        return 0
    if cmd == 'block':
        # block on|entry|off: "on" makes the journal refuse new history, the way a full or failing disk would; "entry"
        # lets the history row in but refuses the entry's own update after it (and every text-only save), so only a
        # save that is one transaction leaves no history behind; "off" allows everything again.
        con.close()
        con = sqlite3.connect(db)
        con.execute('drop trigger if exists robot_block')
        con.execute('drop trigger if exists robot_block_entry')
        if args[0] == 'on':
            con.execute("create trigger robot_block before insert on edits begin "
                        "select raise(fail, 'the disk is full (robot test)'); end")
        elif args[0] == 'entry':
            con.execute("create trigger robot_block_entry before update of text on entries begin "
                        "select raise(fail, 'the disk is full (robot test)'); end")
        con.commit()
        print(f'Database: saving is {"allowed again" if args[0] == "off" else "refused (" + args[0] + ")"}')
        return 0
    print(f'unknown command {cmd}')
    return 2


if __name__ == '__main__':
    sys.exit(main())
