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

# The app's own database, read directly: the screen saying "Saved" is not proof that anything was stored.
db() {
  local DATA
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null)" || return 1
  find "$DATA" -name replay.db -type f 2>/dev/null | head -1
}
# check_rows <what> <expected output> <sql>
check_rows() {
  local FILE GOT=""
  for _ in $(seq 1 10); do
    FILE="$(db)"
    if [ -n "$FILE" ]; then
      GOT="$(sqlite3 -readonly "$FILE" "$3" 2>&1 | tr '\n' ';')"
      if [ "$GOT" = "$2" ]; then echo "Database: $1 (ok: $GOT)"; return 0; fi
    fi
    sleep 2
  done
  echo "FAILED: the app's database $1: got '${GOT:-no database file}', needed '$2'."
  return 1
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
    PID="$(pgrep -f "$NAME.app/$NAME" | head -1)"
    if [ -n "$PID" ]; then
      sample "$PID" 3 -file "$OUT/$F-where-the-app-stood.txt" 2>&1 | tail -2 || true
    else
      echo "The app was not running when the flow failed (processes with its name: $(pgrep -fl "$NAME" | head -3))."
    fi
    # 01 makes the income source and 02 the entries every later flow reads: without them nothing else can pass.
    case "$F" in
      01-*|02-*) break ;;
    esac
    continue
  fi
  # What the app really stored after each flow.
  case "$F" in
    01-*)
      check_rows "holds the one income source made on the welcome screen" "Plumbing|self;" \
        "select name, kind from business" || { FAILED=1; break; }
      check_rows "holds no entries yet" "0;" "select count(*) from entry" || { FAILED=1; break; } ;;
    02-*)
      check_rows "holds exactly the two entries the robot typed" "in|25000|Mrs Patel|se.turnover;out|1250|Screwfix|se.costOfGoods;" \
        "select flow, amount, title, category from entry order by flow" || { FAILED=1; break; } ;;
    03-*)
      check_rows "still holds the same two entries after $F" "2|23750;"         "select count(*), sum(case flow when 'in' then amount else -amount end) from entry" || FAILED=1
      # The quarter pack really went out: the share sheet closed (the count of packs shared went up) and the file the
      # app wrote holds the income source and the two entries' totals (250.00 in, 12.50 out, 237.50 profit).
      check_rows "counts one quarter pack shared" "1;" "select value from setting where key='packsShared'" || FAILED=1
      PACK="$(find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" -name '*quarter-pack*.csv' -type f 2>/dev/null | head -1)"
      if [ -n "$PACK" ] && grep -q "Plumbing" "$PACK" && grep -q "250\.00" "$PACK" && grep -q "12\.50" "$PACK" && grep -q "237\.50" "$PACK"; then
        echo "Quarter pack: $(basename "$PACK") holds Plumbing and both entries' totals (ok)"; cp "$PACK" "$OUT"/
      else
        echo "FAILED: no quarter pack file holding Plumbing and the totals 250.00, 12.50, 237.50 (found: '${PACK:-none}')."; FAILED=1
      fi ;;
    05-*)
      # Delete everything leaves nothing: no entries, no income source, back to the welcome screen, no exported files.
      check_rows "holds nothing after Delete everything" "0|0|0;"         "select (select count(*) from entry), (select count(*) from business), (select count(*) from trip)" || FAILED=1
      LEFT="$(find "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)" -name '*.csv' -type f 2>/dev/null)"
      if [ -n "$LEFT" ]; then echo "FAILED: exported files survived Delete everything: $LEFT"; FAILED=1
      else echo "Files: no exported file left after Delete everything (ok)"; fi ;;
    *)
      # Looking at Export, Pro, Settings and Privacy changes no record.
      check_rows "still holds the same two entries after $F" "2|23750;" \
        "select count(*), sum(case flow when 'in' then amount else -amount end) from entry" || FAILED=1 ;;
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
