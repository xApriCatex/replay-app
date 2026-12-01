"""Exit 0 when a failed Maestro flow had not yet done anything to the app: every step before the failed one was
setup (variables, configuration), the launch subflow, or its sign-in-sheet repeat. Used by run.sh to decide whether
a driver glitch may be retried."""
import json, sys
from pathlib import Path

SETUP = {"defineVariablesCommand", "applyConfigurationCommand", "runFlowCommand", "launchAppCommand",
         "repeatCommand", "waitForAnimationToEndCommand"}

found = sorted(Path(sys.argv[1]).rglob("commands*.json"))
if not found:
    sys.exit(1)
steps = json.loads(found[0].read_text())
for s in steps:
    if (s.get("metadata") or {}).get("status") == "FAILED":
        sys.exit(0)
    if not set((s.get("command") or {}).keys()) <= SETUP:
        sys.exit(1)
sys.exit(1)
