"""Exit 0 when a failed Maestro flow had not yet done anything to the app, so a driver glitch may be retried:
every step before the failed one was setup (variables, configuration) or the launch, AND the failed step itself was
the launch (launchApp, or the sub/launch.yaml subflow), AND nothing in that attempt says the app crashed or exited.
A failure on the first check after launch is never retried: that is how a real one-off app exit looks
(Codex re-judge 7, finding 1). Used by run.sh. `untouched.py --selftest` proves the rule on sample steps."""
import json, sys
from pathlib import Path

SETUP = {"defineVariablesCommand", "applyConfigurationCommand", "runFlowCommand", "launchAppCommand",
         "repeatCommand", "waitForAnimationToEndCommand"}
LAUNCH = {"defineVariablesCommand", "applyConfigurationCommand", "launchAppCommand", "runFlowCommand"}
APP_EXIT = ("crashed", "app is not running", "application is not running", "terminated unexpectedly",
            "exited unexpectedly")


def is_launch(step):
    keys = set((step.get("command") or {}).keys())
    if not keys or not keys <= LAUNCH:
        return False
    if "runFlowCommand" in keys:  # only the launch subflow counts, never another subflow
        return "launch.yaml" in json.dumps(step["command"]["runFlowCommand"])
    return True


def untouched(steps, texts=()):
    if any(w in t.lower() for t in texts for w in APP_EXIT):
        return False
    for s in steps:
        if (s.get("metadata") or {}).get("status") == "FAILED":
            return is_launch(s)
        if not set((s.get("command") or {}).keys()) <= SETUP:
            return False
    return False


def selftest():
    launch = {"command": {"runFlowCommand": {"sourceDescription": "../sub/launch.yaml"}}}
    ok = {"metadata": {"status": "COMPLETED"}}
    fail = {"metadata": {"status": "FAILED"}}
    cases = [
        ([{**launch, **fail}], (), True),
        ([{"command": {"launchAppCommand": {}}, **fail}], (), True),
        ([{"command": {"defineVariablesCommand": {}}, **ok}, {**launch, **fail}], (), True),
        ([{**launch, **ok}, {"command": {"assertConditionCommand": {}}, **fail}], (), False),  # first check after launch
        ([{**launch, **ok}, {"command": {"tapOnElement": {}}, **ok}, {**launch, **fail}], (), False),
        ([{"command": {"runFlowCommand": {"sourceDescription": "../sub/other.yaml"}}, **fail}], (), False),
        ([{**launch, **fail}], ("Maestro: App crashed or stopped while executing flow",), False),
        ([], (), False),
    ]
    bad = [i for i, (steps, texts, want) in enumerate(cases) if untouched(steps, texts) != want]
    print("untouched.py selftest: " + ("ok" if not bad else "FAILED cases %s" % bad))
    return not bad


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        sys.exit(0 if selftest() else 1)
    out = Path(sys.argv[1])
    found = sorted(out.rglob("commands*.json"))
    if not found:
        sys.exit(1)
    texts = [p.read_text(errors="replace") for p in sys.argv[2:] if Path(p).is_file()]
    texts += [p.read_text(errors="replace") for p in out.rglob("*.log")]
    sys.exit(0 if untouched(json.loads(found[0].read_text()), texts) else 1)
