"""Stops the app from the Mac for the robot: `GET /stop` runs `xcrun simctl terminate`, waits until the app's process
is gone and answers "stopped" (or "still running ..." with status 500).

Why: Maestro's own stopApp (and launchApp's default stop) closes the app through Apple's XCTest, and on the cloud Mac
that close can fail ("Failed to terminate app.replayjournal") and take Maestro's driver down with it, mid-flow (run
46725054448, 05c on both phones; 02 and 05a in run 46714999431). Maestro closed apps with simctl before its PR 2374;
this puts that back. Flows call it through sub/stop.yaml. APP-CHECKLIST 43ge.
Usage: stopper.py UDID BUNDLE APPNAME PORT   (run.sh starts it, logs to stdout)."""
import subprocess, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

UDID, BUNDLE, NAME, PORT = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])


def running():
    return subprocess.run(["pgrep", "-f", r"\.app/%s$" % NAME], capture_output=True).returncode == 0


def stop():
    subprocess.run(["xcrun", "simctl", "terminate", UDID, BUNDLE], capture_output=True, timeout=60)
    end = time.time() + 20
    while running() and time.time() < end:
        time.sleep(0.25)
    return not running()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/stop":
            self.send_response(404); self.end_headers(); return
        t = time.time()
        try:
            ok = stop()
            body = "stopped" if ok else "still running 20 s after simctl terminate"
        except Exception as e:  # report, never hang the flow
            ok, body = False, "stop failed: %s" % e
        print("stopper: %s in %.1f s" % (body, time.time() - t), flush=True)
        self.send_response(200 if ok else 500)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print("stopper: listening on 127.0.0.1:%d" % PORT, flush=True)
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
