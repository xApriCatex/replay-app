#!/bin/bash
# Robot run of the real Replay on a simulated iPhone (App Pipeline/PLAYBOOK-qa.md).
#   e2e/run.sh <path to the built .app> [output folder]
# Needs: Xcode, Maestro on PATH, python3 with Pillow.
set -uo pipefail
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
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000

# The newest iOS the Mac has, on a large ordinary iPhone.
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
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
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b | tail -2
xcrun simctl install "$UDID" "$APP" || exit 1
NAME="$(basename "$APP" .app)"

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

FAILED=0
for FLOW in "$HERE"/flows/*.yaml; do
  F="$(basename "$FLOW" .yaml)"
  echo "==== $F ===="
  maestro --device "$UDID" test "$FLOW" \
    --test-output-dir="$OUT/$F" --debug-output="$OUT/$F/debug" --flatten-debug-output \
    --format=JUNIT --output="$OUT/$F.xml"
  CODE=$?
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
    [ -n "$DBF" ] && echo "Entries in the journal now: $(python3 -c 'import sqlite3, sys; print(sqlite3.connect(sys.argv[1]).execute("select count(*) from entries").fetchone()[0])' "$DBF" 2>&1)"
    # The installed bundle is named after the app id, the program inside it after the app.
    PID="$(pgrep -f "$NAME.app/" | head -1)"
    if [ -n "$PID" ]; then
      sample "$PID" 3 -file "$OUT/$F-where-the-app-stood.txt" 2>&1 | tail -2 || true
    else
      echo "The app was not running when the flow failed (processes with its name: $(pgrep -fl "$NAME" | head -3))."
    fi
    # 01 gives consent and 02 writes the entry every later flow reads: without them nothing else can pass.
    case "$F" in
      01-*|02-*) break ;;
    esac
    continue
  fi
  # What the app really stored after each flow.
  case "$F" in
    01-*)
      check sql "select v from settings where k='historyMode'" "always;" || { FAILED=1; break; }
      check sql "select count(*) from entries" "0;" || { FAILED=1; break; } ;;
    02-*)
      # One entry, its text exactly as the robot left it, a history that rebuilds it, and the deleted word kept in it.
      check sql "select text, history from entries" "I am fine. Then I slept.|1;" || { FAILED=1; break; }
      check rebuild || { FAILED=1; break; }
      check deleted "sad" || FAILED=1
      # every step was recorded as it happened, not only the end: the word typed, the word gone, then the rest
      check states "I am sad" "I am " "I am fine. Then I slept." || FAILED=1
      copy_db db-after-02 || FAILED=1
      # the long pause the robot took (over 10 s) is in the stored times
      check sql "select count(*) > 0 from edits e join edits f on f.entry = e.entry and f.seq = e.seq + 1 where f.t - e.t >= 10000" "1;" || FAILED=1 ;;
    03-*|04-*)
      check sql "select count(*), sum(history) from entries" "1|1;" || FAILED=1
      check rebuild || FAILED=1 ;;
    05-*)
      # The entry whose history was turned off: its text kept, no edits, and the word typed then deleted is gone from disk.
      check sql "select text, history, edits from entries where text = 'All ok'" "All ok|0|0;" || FAILED=1
      check rebuild || FAILED=1
      check absent zanzibarquux zanzibar || FAILED=1 ;;
    06-*)
      # "Forget how this was written" on the first entry: the text stays, nothing of how it was written does.
      check sql "select text, history, edits from entries where text like 'I am fine%'" "I am fine. Then I slept.|0|0;" || FAILED=1
      check sql "select count(*) from edits" "0;" || FAILED=1
      check absent "sad" || FAILED=1 ;;
    07-*)
      # Text only, then Ask: the text-only entry keeps no history; the asked one keeps it as chosen.
      check sql "select text, history from entries where text in ('Plain note', 'Asked note') order by text" "Asked note|1;Plain note|0;" || FAILED=1
      check rebuild || FAILED=1 ;;
    08-*)
      # Reopened after the app was closed: carrying on writing keeps the history whole and in order.
      check sql "select text from entries where text like 'Asked note%'" "Asked note, again.;" || FAILED=1
      check rebuild || FAILED=1
      check states "Asked note" "Asked note, again." || FAILED=1
      copy_db db-after-08 || FAILED=1 ;;
    09-*)
      check sql "select (select count(*) from entries), (select count(*) from edits)" "0|0;" || FAILED=1
      check absent "Asked note" "Plain note" "slept" || FAILED=1
      copy_db db-after-09 || FAILED=1 ;;
  esac
done

xcrun simctl spawn "$UDID" log show --last 30m --style compact \
  --predicate "processImagePath CONTAINS \"$NAME\"" > "$OUT/app.log" 2>/dev/null || true
grep -n -i -E "fatal|exception|crash" "$OUT/app.log" | tail -40 || true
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
echo "ROBOT RUN PASSED"
