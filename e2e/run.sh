#!/bin/bash
# Robot run of the real Replay on a simulated iPhone (App Pipeline/PLAYBOOK-qa.md).
#   e2e/run.sh <path to the built .app> [output folder]
# Needs: Xcode, Maestro on PATH, python3 with Pillow.
set -uo pipefail
RUN_STARTED="$(date '+%Y-%m-%d %H:%M:%S')"  # the app log is read from here, however long the run takes
APP="$1"
OUT="${2:-e2e-out}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BUNDLE=app.replayjournal
# Nothing from an earlier run may be measured as if it were this one's.
rm -rf "$OUT"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
touch "$OUT/.started"
export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_DISABLE_UPDATE_CHECK=true
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
# Driver start-up limit: set here only (5 min; the cloud Mac can be slow to start it).
export MAESTRO_DRIVER_STARTUP_TIMEOUT=300000

# The newest iOS the Mac has, on a large ordinary iPhone; PHONE=small: on the smallest iPhone it has (Codex re-judge 6).
UDID=$(xcrun simctl list devices available -j | PHONE="${PHONE:-large}" python3 -c '
import json, os, re, sys
small = os.environ["PHONE"] == "small"
d = json.load(sys.stdin)["devices"]
best = None
for runtime, devs in d.items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m:
        continue
    ver = (int(m.group(1)), int(m.group(2)))
    for x in devs:
        n = x["name"]
        if not n.startswith("iPhone"):
            continue
        if small:  # the smallest screen: SE, then mini, then the "e" model, then the plain one
            rank = (ver, "SE" in n, "mini" in n, n.endswith("e"), not any(w in n for w in ("Pro", "Plus", "Max", "Air")), n)
        else:
            rank = (ver, "Pro Max" in n, "Pro" in n, n)
        if best is None or rank > best[0]:
            best = (rank, x["udid"], n, runtime)
if not best:
    sys.exit("no iPhone simulator on this Mac")
print(best[1])
print(best[2], best[3], file=sys.stderr)
')
test -n "$UDID" || exit 1
echo "Simulator: $UDID"
# The robot types made-up words ("offkept") into text that is already there, and the keyboard's spell check and
# autocorrect acted on them: build 19 showed "offkept" gone with "off kept" offered above the keys (runs 16-19, 05d).
# A user's keyboard is theirs; the robot's keyboard is set to type exactly what it is told, before the phone starts.
xcrun simctl shutdown "$UDID" 2>/dev/null || true
PREFS="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Preferences/com.apple.Preferences"
for K in KeyboardAutocorrection KeyboardCheckSpelling KeyboardPrediction KeyboardShowPredictionBar KeyboardInlinePredictions; do
  defaults write "$PREFS" "$K" -bool NO
done
echo "Keyboard corrections off:"; defaults read "$PREFS" | grep -E "Keyboard" || true
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b | tail -2
xcrun simctl install "$UDID" "$APP" || exit 1
NAME="$(basename "$APP" .app)"

# Reduce Motion on or off for the whole simulated phone (Settings > Accessibility > Motion), and read back.
motion() {
  xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility ReduceMotionEnabled -bool "$1" || { echo "FAILED: could not set Reduce Motion $1"; return 1; }
  xcrun simctl spawn "$UDID" notifyutil -p com.apple.accessibility.reduce.motion.status >/dev/null 2>&1 || true
  echo "Reduce Motion now: $(xcrun simctl spawn "$UDID" defaults read com.apple.Accessibility ReduceMotionEnabled 2>/dev/null)"
}

# The app's own journal file, read directly.
db() {
  local DATA
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null)" || return 1
  find "$DATA" -name journal.db -type f 2>/dev/null | head -1
}
check() { # check <check_db.py arguments...>
  local FILE
  for _ in $(seq 1 10); do FILE="$(db)"; [ -n "$FILE" ] && break; sleep 2; done
  if [ -z "$FILE" ]; then echo "FAILED: no journal file in the app's data"; return 1; fi
  python3 "$HERE/check_db.py" "$FILE" "$@"
}
copy_db() { # copy_db [subfolder]: a consistent copy of the journal as it is now, for the judge to read afterwards
  local FILE DEST="$OUT/${1:-}"; FILE="$(db)"; mkdir -p "$DEST"
  if [ -z "$FILE" ]; then echo "SNAPSHOT FAILED (${1:-}): no journal file found"; return 1; fi
  # SQLite's own backup, so the copy is whole even with the app open; then the copy must pass its own integrity check.
  python3 - "$FILE" "$DEST/journal.db" <<'PY' || { echo "SNAPSHOT FAILED (${1:-})"; return 1; }
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
ok = dst.execute("pragma integrity_check").fetchone()[0]
rows = dst.execute("select count(*) from entries").fetchone()[0]
print(f"snapshot {sys.argv[2]}: integrity {ok}, {rows} entries")
sys.exit(0 if ok == "ok" else 1)
PY
}

data_dir() { xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null; }
# Every entry there should be, in text order, with whether it keeps history; and every earlier entry kept its id.
inventory() { # inventory "<text|history;...>" [--gone <text of an entry deleted on purpose>...]
  local WANT="$1"; shift
  check sql "select text, history from entries order by text" "$WANT" || return 1
  check keep "$OUT/entry-ids.txt" "$@"
}
# No trace of these words anywhere in the app's data folder (the journal, caches, anything else it wrote).
gone() { check absent --root "$(data_dir)" "$@"; }

# The flows, in order. Every one must exist and run, and every one has its stored-data check below: a flow that is
# missing, extra or unchecked fails the run (Codex review of run 3: a deleted flow used to vanish silently).
FLOWS="01-consent 02-write 03-replay 03b-speed-and-slider 03c-big-text-and-away 03d-reduce-motion 04-marks-and-details 05a-history-kept 05b-history-off 05c-typed-while-off 05d-history-back-on 06-forget
07-ask-and-text-only 08-relaunch-and-continue 08b-save-fails 08c-save-recovers 08d-done-after-recovery 08e-half-save-fails
08f-more-history 09a-delete-cancel 09a-delete-one 09b-forget-all-cancel 09c-forget-all 09-delete-everything"
FAILED=0
for X in "$HERE"/flows/*.yaml; do
  case " $(echo $FLOWS) " in *" $(basename "$X" .yaml) "*) ;; *) echo "FAILED: flow $(basename "$X") is not in the list in run.sh"; FAILED=1 ;; esac
done
FIRST="I am fine. Then I slept."
LATER="Asked note, again. Saved later. More."
PAUSE_S=""
# 03b's long replay of known length: 600 keys, one every half second (5 min; at 4x 75 s, so the robot's slow
# taps and clock readings cannot run it to the end before the pause: build 21 did at 180 keys), put straight into
# the journal with the app
# stopped (the app reads the journal afresh each time a screen opens), and taken out again after.
SEED_TEXT="$(python3 -c "print(('Steady seeded line, ' * 30)[:600])")"
RAN=0
RETRIED=""
# The flows close the app through this Mac-side helper (sub/stop.yaml), never Maestro's stopApp: its XCTest close
# can fail and take the driver down mid-flow (run 46725054448, 05c on both phones). APP-CHECKLIST 43ge.
python3 "$HERE/stopper.py" "$UDID" "$BUNDLE" "$NAME" 17777 > "$OUT/stopper.log" 2>&1 &
STOPPER=$!
trap 'kill $STOPPER 2>/dev/null' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do grep -qs listening "$OUT/stopper.log" && break; sleep 1; done
grep -qs listening "$OUT/stopper.log" || { echo "FAILED: the robot's app stopper did not start"; cat "$OUT/stopper.log"; exit 1; }
for F in $FLOWS; do
  FLOW="$HERE/flows/$F.yaml"
  echo "==== $F ===="
  if [ ! -f "$FLOW" ]; then echo "FAILED: flow $F.yaml is missing"; FAILED=1; continue; fi
  # Before 08b: the journal refuses new history, as a full disk would. After it: allowed again, with the app still open.
  # Before 08e: history rows go in but the entry's own update after them is refused, so only a one-transaction save
  # leaves nothing behind.
  case "$F" in
    08b-*) check block on || FAILED=1 ;;
    08c-*) check block off || FAILED=1 ;;
    08e-*) check block entry || FAILED=1 ;;
  esac
  # 03 is told the length of the stored pause, rounded the way the app rounds it, to check the label it shows.
  VARS=()
  case "$F" in
    03-*)
      if [ -z "$PAUSE_S" ]; then echo "FAILED: the stored pause was not measured after 02"; FAILED=1; PAUSE_S=0; fi
      VARS=(-e "PAUSE_S=$PAUSE_S") ;;
    03b-*)
      xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
      check seed "$SEED_TEXT" 500 "$OUT/seed-snapshot.json" || FAILED=1
      read -r SEED_MS N20 N50 N80 <<< "$(check points "$SEED_TEXT" 0.2 0.5 0.8)"
      echo "Seeded replay: $SEED_MS ms; keys shown at 20/50/80%: $N20 $N50 $N80"
      VARS=(-e "SEED_TEXT=$SEED_TEXT" -e "SEED_MS=$SEED_MS" -e "N20=$N20" -e "N50=$N50" -e "N80=$N80" -e "SEED_STEP=500" -e "LEAD_IN=600") ;;
    03c-*)
      # The 3-minute seeded entry again: the robot's own 22 s entry ran to its end before Home on a slow Mac (run
      # 46667120990: a 1.5 s wait took 18 s). Taken out again after the flow, pass or fail.
      xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
      check seed "$SEED_TEXT" 500 "$OUT/seed-snapshot-03c.json" || FAILED=1
      # the largest text size iOS offers, put back to the usual size straight after the flow, pass or fail
      xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large || { echo "FAILED: could not set the text size"; FAILED=1; } ;;
    03d-*)
      # Reduce Motion on and the largest text, with the app stopped so it reads them afresh; both put back after.
      xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
      motion true || FAILED=1
      xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large || { echo "FAILED: could not set the text size"; FAILED=1; } ;;
  esac
  RAN=$((RAN + 1))
  # (the odd form keeps the Mac's bash 3.2 from calling an empty list unset)
  maestro --device "$UDID" test ${VARS[@]+"${VARS[@]}"} "$FLOW" \
    --test-output-dir="$OUT/$F" --debug-output="$OUT/$F/debug" --flatten-debug-output \
    --format=JUNIT --output="$OUT/$F.xml" 2>&1 | tee "$OUT/$F.console"
  CODE=${PIPESTATUS[0]}
  # Maestro's own driver can lose track of which app is in front ("No foreground app found": run 46640705110, 05b,
  # large phone, app idle on its home screen for the whole minute). Only then, and only if the flow had not yet done
  # anything to the app (every step before the failed one was setup or launch), the flow runs once more, said loudly.
  # The same for the driver dying under the launch step ("Device became unreachable while processing terminateApp":
  # run 46680348013, 03 and 08e) and for a driver that never started, so no step ran ("iOS driver not ready in time":
  # the same run, 02). A failure inside the flow's own steps is never retried.
  # A failed first check after launch counts only with the app proven alive: its process still running and no crash
  # report since the run began (run 46714999431, 03b small phone: the driver lost a live, idle app). APP-CHECKLIST 43gd.
  GLITCH=""
  if [ $CODE -ne 0 ]; then
    ALIVE=""
    if pgrep -f "\.app/$NAME\$" >/dev/null && ! find ~/Library/Logs/DiagnosticReports -newer "$OUT/.started" -iname "*$NAME*" 2>/dev/null | grep -q .; then
      ALIVE="--alive"
    fi
    echo "Retry check for $F: app ${ALIVE:+alive}${ALIVE:-not proven alive}"
    if grep -qs "No foreground app found" "$OUT/$F"/debug/xctest_runner_*.log && python3 "$HERE/untouched.py" "$OUT/$F" $ALIVE "$OUT/$F.console"; then
      GLITCH="Maestro's driver lost the app in front before the flow had touched it"
    elif grep -rqs "Device became unreachable" "$OUT/$F" "$OUT/$F.console" && python3 "$HERE/untouched.py" "$OUT/$F" "$OUT/$F.console"; then
      GLITCH="Maestro's driver died during the launch step, before the flow had touched the app"
    elif grep -qs "iOS driver not ready in time" "$OUT/$F.console" && ! find "$OUT/$F" -name "commands*.json" 2>/dev/null | grep -q .; then
      GLITCH="Maestro's driver never started, so no step ran"
    fi
  fi
  if [ -n "$GLITCH" ]; then
    echo "RETRIED: $F ($GLITCH)"
    RETRIED="$RETRIED $F"
    mv "$OUT/$F" "$OUT/$F-first-try"
    mv "$OUT/$F.console" "$OUT/$F-first-try.console" 2>/dev/null || true
    maestro --device "$UDID" test ${VARS[@]+"${VARS[@]}"} "$FLOW"       --test-output-dir="$OUT/$F" --debug-output="$OUT/$F/debug" --flatten-debug-output       --format=JUNIT --output="$OUT/$F.xml" 2>&1 | tee "$OUT/$F.console"
    CODE=${PIPESTATUS[0]}
  fi
  case "$F" in 03c-*|03d-*) xcrun simctl ui "$UDID" content_size large || { echo "FAILED: could not put the text size back"; FAILED=1; } ;; esac
  case "$F" in 03d-*) xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true; motion false || FAILED=1 ;; esac
  if [ $CODE -ne 0 ]; then
    FAILED=1
    echo "FAILED: $F (exit $CODE)."
    xcrun simctl io "$UDID" screenshot "$OUT/$F-at-failure.png" >/dev/null 2>&1 || true
    # What was on screen, as text, so a failure can be read from the log alone.
    echo "On screen when it failed:"
    maestro --device "$UDID" hierarchy 2>/dev/null | python3 -c '
import json, sys
seen = []
def walk(n):
    a = n.get("attributes", {})
    for k in ("text", "accessibilityText", "hintText"):
        v = (a.get(k) or "").strip()
        # Same words in two places (a row and an alert button) are both listed.
        if v and (v, a.get("bounds")) not in seen:
            seen.append((v, a.get("bounds")))
            print("  " + v[:120] + "  [" + a.get("bounds", "") + "]")
    for c in n.get("children", []):
        walk(c)
try:
    walk(json.load(sys.stdin))
except Exception as e:
    print("  (could not read the screen: %s)" % e)
' || true
    DBF="$(db)"
    [ -n "$DBF" ] && echo "Entries in the journal now: $(python3 -c 'import sqlite3, sys; print(sqlite3.connect(sys.argv[1]).execute("select text from entries").fetchall())' "$DBF" 2>&1)"
    # The installed bundle is named after the app id, the program inside it after the app.
    # Which step of the flow failed, and the three before it (Maestro's own record, so the log alone says where).
    python3 - "$OUT/$F" <<'PY' || true
import json, sys
from pathlib import Path
found = sorted(Path(sys.argv[1]).rglob('commands*.json'))
if not found:
    print('(no step record from Maestro under %s: %s)' % (sys.argv[1], ', '.join(p.name for p in Path(sys.argv[1]).rglob('*'))[:300]))
for p in found:
    steps = json.loads(p.read_text())
    for i, s in enumerate(steps):
        st = (s.get('metadata') or {}).get('status')
        if st == 'FAILED':
            print('Failed step %d: %s' % (i + 1, json.dumps(s.get('command'))[:300]))
            for b in steps[max(0, i - 3):i]:
                print('  after (%s ms): %s' % ((b.get('metadata') or {}).get('duration'), json.dumps(b.get('command'))[:200]))
PY
    # The program sits inside a bundle named after the app id: .../app.replayjournal-123.app/Replay
    PID="$(pgrep -f "\.app/$NAME\$" | head -1)"
    if [ -n "$PID" ]; then
      sample "$PID" 3 -file "$OUT/$F-where-the-app-stood.txt" 2>&1 | tail -2 || true
    else
      echo "The app was not running when the flow failed (processes with its name: $(pgrep -fl "$NAME" | head -3))."
    fi
    # 01 gives consent and 02 writes the entry every later flow reads: without them nothing else can pass.
    # The 05 flows build the "All ok" entry every later flow's stored-data check counts, so after one fails the rest
    # only fail with it (builds 18-19: about 15 free Mac minutes each, of 500 a month); the run stops there too.
    case "$F" in
      01-*|02-*|05*) echo "Stopping: the flows after $F depend on what it leaves behind."; break ;;
      08b-*|08e-*) check block off || true ;; # never leave the journal refusing saves for the flows after
      03b-*) xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1; check unseed "$SEED_TEXT" "$OUT/seed-snapshot.json" || true ;; # nor the seeded entry in
      03c-*) xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1; check unseed "$SEED_TEXT" "$OUT/seed-snapshot-03c.json" || true ;;
    esac
    continue
  fi
  [ "${F#08e-}" != "$F" ] && { check block off || FAILED=1; }
  # What the app really stored after each flow.
  case "$F" in
    01-*)
      check sql "select v from settings where k='historyMode'" "always;" || { FAILED=1; break; }
      check sql "select count(*) from entries" "0;" || { FAILED=1; break; } ;;
    02-*)
      # One entry, its text exactly as the robot left it, a history that rebuilds it, and the deleted word kept in it.
      inventory "$FIRST|1;" || { FAILED=1; break; }
      check rebuild || { FAILED=1; break; }
      check deleted "glumvortex" || FAILED=1
      # every step was recorded as it happened, not only the end: the word typed, the word gone, then the rest
      check states "I am glumvortex" "I am " "$FIRST" || FAILED=1
      # and each key exactly as the robot pressed it, one edit per key, nothing extra or merged (Codex re-judge 6)
      check keys "$FIRST" "+I am glumvortex" -10 "+fine. Then I slept." || FAILED=1
      copy_db db-after-02 || FAILED=1
      # the long pause the robot took (over 10 s) is in the stored times
      check sql "select count(*) > 0 from edits e join edits f on f.entry = e.entry and f.seq = e.seq + 1 where f.t - e.t >= 10000" "1;" || FAILED=1
      # its length in whole seconds, rounded as the app rounds it (half up), for 03 to find on screen
      PAUSE_S="$(python3 -c 'import sqlite3, sys; g = sqlite3.connect(sys.argv[1]).execute("select max(f.t - e.t) from edits e join edits f on f.entry = e.entry and f.seq = e.seq + 1").fetchone()[0]; print(int(g / 1000 + 0.5))' "$(db)")" || PAUSE_S=""
      echo "Database: the long pause is stored as about $PAUSE_S s" ;;
    03d-*)
      # Watching with Reduce Motion changed nothing stored.
      inventory "$FIRST|1;" || FAILED=1 ;;
    03c-*)
      # Leaving and coming back changed nothing stored, of the seeded entry or the robot's own.
      xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
      check unseed "$SEED_TEXT" "$OUT/seed-snapshot-03c.json" || FAILED=1
      inventory "$FIRST|1;" || FAILED=1
      check rebuild || FAILED=1 ;;
    03b-*)
      # Watching changed nothing of the seeded entry; it is taken out, and the robot's own entry is as it was.
      xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
      check unseed "$SEED_TEXT" "$OUT/seed-snapshot.json" || FAILED=1
      inventory "$FIRST|1;" || FAILED=1
      check rebuild || FAILED=1 ;;
    03-*|04-*)
      inventory "$FIRST|1;" || FAILED=1
      check rebuild || FAILED=1 ;;
    05a-*)
      # Closed without Done: the text is saved, and the made-up word typed and deleted is in the kept history.
      inventory "All ok|1;$FIRST|1;" || FAILED=1
      check rebuild || FAILED=1
      check deleted "zanzibarquux" || FAILED=1 ;;
    05b-*)
      # Checked the moment history is turned off, before another key or Done: nothing of how it was written is left.
      inventory "All ok|0;$FIRST|1;" || FAILED=1
      check sql "select edits, (select count(*) from edits e where e.entry = entries.id) from entries where text = 'All ok'" "0|0;" || FAILED=1
      check rebuild || FAILED=1
      gone zanzibarquux || FAILED=1 ;;
    05c-*)
      # A word typed and deleted while history was off, then the app closed without Done: neither word anywhere.
      inventory "All ok|0;$FIRST|1;" || FAILED=1
      check sql "select edits, (select count(*) from edits e where e.entry = entries.id) from entries where text = 'All ok'" "0|0;" || FAILED=1
      check rebuild || FAILED=1
      gone zanzibarquux plughwompy || FAILED=1 ;;
    05d-*)
      # History back on: it starts from the text as it was when turned on ("All ok offkept", typed while off), keeps
      # the words typed and deleted after, before and after a relaunch, and the words forgotten in 05b and never kept
      # in 05c are still nowhere.
      inventory "All ok|1;$FIRST|1;" || FAILED=1
      check sql "select base, edits > 0, (select count(*) from edits e where e.entry = entries.id) = edits from entries where text = 'All ok'" "All ok offkept|1|1;" || FAILED=1
      check rebuild || FAILED=1
      check states "All ok offkept" "All ok offkept zorbleplink" "All ok offkept" "All ok offkept plinkwort" "All ok offkept" "All ok" || FAILED=1
      check deleted "zorbleplink" || FAILED=1
      check deleted "plinkwort" || FAILED=1
      check deleted "offkept" || FAILED=1
      gone zanzibarquux plughwompy || FAILED=1 ;;
    06-*)
      # "Forget how this was written" on the first entry: the text stays, nothing of how it was written does.
      inventory "All ok|1;$FIRST|0;" || FAILED=1
      check sql "select count(*) from edits e join entries n on n.id = e.entry where n.text = '$FIRST'" "0;" || FAILED=1
      check deleted "zorbleplink" || FAILED=1
      gone glumvortex || FAILED=1 ;;
    07-*)
      # Text only, Ask then Text only, Ask then Keep: only the last keeps history; the deleted made-up words are nowhere.
      inventory "All ok|1;Asked note|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1
      gone qvxjkw wmbtfz || FAILED=1 ;;
    08-*)
      # Closed mid-sentence without Done: the text is exactly what was on screen, and every step, the deleted word too.
      inventory "All ok|1;Asked note, again.|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1
      check states "Asked note" "Asked note, again. xqzwvy" "Asked note, again." || FAILED=1
      check deleted "xqzwvy" || FAILED=1
      copy_db db-after-08 || FAILED=1 ;;
    08b-*)
      # Nothing was saved while saving failed, and nothing half-saved: the stored text and history still agree.
      inventory "All ok|1;Asked note, again.|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1 ;;
    08c-*)
      # Once saving works again, everything typed while it failed is saved by the retry alone, before Done is
      # pressed, in order, history and all.
      inventory "All ok|1;$LATER|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1
      check states "Asked note, again." "Asked note, again. " "Asked note, again. Saved later." "$LATER" || FAILED=1
      check sql "select count(*) from sqlite_master where type = 'trigger'" "0;" || FAILED=1 ;;
    08d-*)
      inventory "All ok|1;$LATER|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1 ;;
    08e-*)
      # Both failed saves left everything exactly as before: no history row without its text, no text without its row.
      inventory "All ok|1;$LATER|1;Asked plain|0;$FIRST|0;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1
      check sql "select count(*) from sqlite_master where type = 'trigger'" "0;" || FAILED=1 ;;
    08f-*)
      # Two more entries that keep their history, each with a made-up word typed and deleted: so delete-one removes an
      # entry that has history, and forget-all has three histories to forget, not one (Codex review 3).
      inventory "All ok|1;$LATER|1;Asked plain|0;Doomed draft|1;$FIRST|0;Kept too|1;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1
      check deleted "kwomblefy" || FAILED=1
      check deleted "frazzmink" || FAILED=1
      check dump "$OUT/before-delete-cancel.json" || FAILED=1 ;;
    09a-delete-cancel)
      # Checked before anything else is done: Cancel changed nothing at all, not one field of one entry or edit.
      check same "$OUT/before-delete-cancel.json" || FAILED=1 ;;
    09a-*)
      # Only "Doomed draft" went, history and all; every other entry is still there under its id, the other three
      # histories are whole, and its words, the deleted one too, are nowhere.
      inventory "All ok|1;$LATER|1;Asked plain|0;$FIRST|0;Kept too|1;Plain note|0;" --gone "Doomed draft" || FAILED=1
      check rebuild || FAILED=1
      # every survivor, every field and every edit, exactly as before the delete (a history damaged but still whole
      # would pass the rebuild alone: Codex re-judge 4)
      check same "$OUT/before-delete-cancel.json" --without "Doomed draft" || FAILED=1
      check sql "select count(distinct entry) from edits" "3;" || FAILED=1
      gone "Doomed draft" kwomblefy || FAILED=1
      check dump "$OUT/before-forget-cancel.json" || FAILED=1 ;;
    09b-*)
      # Cancel forgot nothing: every field of every entry and edit is exactly as before.
      check same "$OUT/before-forget-cancel.json" || FAILED=1 ;;
    09c-*)
      # Forget all: every text stays, no history at all for either entry that had one, and the words deleted in 08
      # and 08f are nowhere.
      inventory "All ok|0;$LATER|0;Asked plain|0;$FIRST|0;Kept too|0;Plain note|0;" || FAILED=1
      check sql "select count(*), (select sum(edits) from entries), (select count(*) from entries where base != '') from edits" "0|0|0;" || FAILED=1
      gone xqzwvy frazzmink zorbleplink offkept plinkwort || FAILED=1 ;;
    09-*)
      check sql "select (select count(*) from entries), (select count(*) from edits)" "0|0;" || FAILED=1
      gone "Asked note" "Plain note" "Saved later" "slept" "Asked plain" "Kept too" || FAILED=1
      copy_db db-after-09 || FAILED=1 ;;
    *)
      echo "FAILED: $F has no stored-data check in run.sh"; FAILED=1 ;;
  esac
done
N=$(echo $FLOWS | wc -w)
if [ "$RAN" -ne "$N" ]; then echo "FAILED: $RAN of $N flows ran"; FAILED=1; fi

# The app's own log must never hold what was written (Codex reviews of run 3, 2 and 3): not the made-up words, not a
# part of one, and not one key at a time. The scan proves itself on sample logs first; a log that could not be
# collected, or is empty, proves nothing, so it fails.
python3 "$HERE/scan_log.py" --selftest || FAILED=1
if ! xcrun simctl spawn "$UDID" log show --start "$RUN_STARTED" --style compact     --predicate "processImagePath CONTAINS \"$NAME\"" > "$OUT/app.log" 2> "$OUT/app-log-errors.txt"; then
  echo "FAILED: collecting the app's log failed: $(head -c 300 "$OUT/app-log-errors.txt")"; FAILED=1
fi
grep -n -i -E "fatal|exception|crash" "$OUT/app.log" | tail -40 || true
if [ ! -s "$OUT/app.log" ]; then
  echo "FAILED: the app's log could not be collected, so it cannot be checked for what was written"; FAILED=1
else
  python3 "$HERE/scan_log.py" "$OUT/app.log" glumvortex zanzibarquux plughwompy qvxjkw wmbtfz xqzwvy kwomblefy frazzmink zorbleplink offkept plinkwort "Saved later" || FAILED=1
fi
# Crash reports written since this run began (they can land a few seconds late).
sleep 5
CRASHES="$(find "$HOME/Library/Logs/DiagnosticReports" -type f -newer "$OUT/.started" -iname "*$NAME*" 2>/dev/null)"
if [ -n "$CRASHES" ]; then
  echo "The app CRASHED during the run:"; echo "$CRASHES"
  FAILED=1
  echo "$CRASHES" | while read -r C; do cp "$C" "$OUT"/ 2>/dev/null || true; done
fi

echo "==== screenshots ===="
python3 "$HERE/check_shots.py" "$OUT" || FAILED=1
xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
if [ $FAILED -ne 0 ]; then echo "ROBOT RUN FAILED"; exit 1; fi
[ -n "$RETRIED" ] && echo "Flows run twice after a driver glitch:$RETRIED"
echo "ROBOT RUN PASSED"
