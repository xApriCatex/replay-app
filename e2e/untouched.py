"""Exit 0 when a failed Maestro flow had not yet done anything to the app, so a driver glitch may be retried.

Every step before the failed one was setup (variables, configuration) or the launch, nothing in that attempt says
the app crashed or exited, and either
  - the failed step was the launch itself (launchApp, or the sub/launch.yaml subflow), or
  - the failed step was the first check after launch AND run.sh proved the app alive (`--alive`: its process still
    running and no crash report since the run began). Maestro's driver can lose a live app ("No foreground app
    found" 474 times while the app sat idle in its run loop: run 46714999431, 03b, small phone); without the proof
    that is also how a one-off app exit looks, so it is never retried (Codex re-judge 7, finding 1).
Used by run.sh: `untouched.py OUTDIR [--alive] [TEXTFILE...]`. `untouched.py --selftest` proves the rule."""
import json, sys, tempfile
from pathlib import Path

SETUP = {"defineVariablesCommand", "applyConfigurationCommand", "runFlowCommand", "launchAppCommand",
         "repeatCommand", "waitForAnimationToEndCommand"}
LAUNCH = {"defineVariablesCommand", "applyConfigurationCommand", "launchAppCommand", "runFlowCommand"}
CHECK = {"assertConditionCommand"}
APP_EXIT = ("crashed", "app is not running", "application is not running", "terminated unexpectedly",
            "exited unexpectedly")


STOPPER = "127.0.0.1:17777/stop"  # sub/stop.yaml closes the app from the Mac before each launch (43ge)


def keys(step):
    return set((step.get("command") or {}).keys())


def is_setup(step):
    k = keys(step)
    return k <= SETUP or (k == {"evalScriptCommand"} and STOPPER in json.dumps(step["command"]))


def is_launch(step):
    k = keys(step)
    if not k or not k <= LAUNCH:
        return False
    if "runFlowCommand" in k:  # only the launch subflow counts, never another subflow
        return "launch.yaml" in json.dumps(step["command"]["runFlowCommand"])
    return True


def untouched(steps, texts=(), alive=False):
    if any(w in t.lower() for t in texts for w in APP_EXIT):
        return False
    launched = False
    for s in steps:
        if (s.get("metadata") or {}).get("status") == "FAILED":
            return is_launch(s) or (alive and launched and keys(s) <= CHECK and bool(keys(s)))
        if not is_setup(s):
            return False
        launched = launched or is_launch(s)
    return False


def main(args):
    alive = "--alive" in args
    args = [a for a in args if a != "--alive"]
    out = Path(args[0])
    found = sorted(out.rglob("commands*.json"))
    if not found:
        return 1
    texts = [Path(p).read_text(errors="replace") for p in args[1:] if Path(p).is_file()]
    texts += [p.read_text(errors="replace") for p in out.rglob("*.log")]
    return 0 if untouched(json.loads(found[0].read_text()), texts, alive) else 1


def selftest():
    launch = {"command": {"runFlowCommand": {"sourceDescription": "../sub/launch.yaml"}}}
    ok = {"metadata": {"status": "COMPLETED"}}
    fail = {"metadata": {"status": "FAILED"}}
    check = {"command": {"assertConditionCommand": {}}}
    stop = {"command": {"evalScriptCommand": {"scriptString": "http.get('http://127.0.0.1:17777/stop')"}}}
    cases = [
        ([{**launch, **fail}], (), False, True),
        ([{"command": {"launchAppCommand": {}}, **fail}], (), False, True),
        ([{"command": {"defineVariablesCommand": {}}, **ok}, {**launch, **fail}], (), False, True),
        ([{**launch, **ok}, {**check, **fail}], (), False, False),  # first check after launch, app not proven alive
        ([{**launch, **ok}, {**check, **fail}], (), True, True),    # ... proven alive: the driver lost it
        ([{**check, **fail}], (), True, False),                      # a check before any launch
        ([{**launch, **ok}, {"command": {"tapOnElement": {}}, **ok}, {**check, **fail}], (), True, False),
        ([{**launch, **ok}, {"command": {"tapOnElement": {}}, **fail}], (), True, False),
        ([{"command": {"runFlowCommand": {"sourceDescription": "../sub/other.yaml"}}, **fail}], (), False, False),
        ([{**launch, **fail}], ("Maestro: App crashed or stopped while executing flow",), False, False),
        ([{**launch, **ok}, {**check, **fail}], ("App crashed",), True, False),
        ([], (), True, False),
        ([{**launch, **ok}, {**stop, **ok}, {"command": {"launchAppCommand": {}}, **ok}, {**check, **fail}], (), True, True),
        ([{**launch, **ok}, {"command": {"evalScriptCommand": {"scriptString": "output.x = 1"}}, **ok}, {**check, **fail}],
         (), True, False),
    ]
    bad = [i for i, (steps, texts, alive, want) in enumerate(cases) if untouched(steps, texts, alive) != want]
    # The command-line path too, on files (run 46714999431 broke there while the rule above passed).
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "debug").mkdir()
        (Path(d) / "debug" / "commands.json").write_text(json.dumps([{**launch, **ok}, {**check, **fail}]))
        console = Path(d) / "flow.console"
        console.write_text("No foreground app found\n")
        if main([d, str(console)]) != 1 or main([d, "--alive", str(console)]) != 0:
            bad.append("command line")
        console.write_text("App crashed or stopped\n")
        if main([d, "--alive", str(console)]) != 1:
            bad.append("command line, crash text")
    print("untouched.py selftest: " + ("ok" if not bad else "FAILED cases %s" % bad))
    return not bad


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        sys.exit(0 if selftest() else 1)
    sys.exit(main(sys.argv[1:]))
