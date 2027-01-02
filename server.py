#!/usr/bin/env python3
"""Serve public/ and re-export when Calibre's metadata.db changes."""
import json, queue, subprocess, sys, threading, time
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
PUBLIC = ROOT / "public"
PORT = CONFIG["port"]

sse_clients = []
sse_lock = threading.Lock()
_export_proc = None
_export_lock = threading.Lock()   # for only one export at a time


def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


def broadcast(event, data):
    """Send an SSE event to all connected clients. Dead clients are pruned."""
    with sse_lock:
        dead = []
        for q in sse_clients:
            try:
                q.put_nowait((event, data))
            except Exception:
                dead.append(q)
        for q in dead:
            sse_clients.remove(q)


def export_library():
    """Run export.py as a subprocess, streaming its stdout to SSE clients."""
    global _export_proc
    if not _export_lock.acquire(blocking=False):
        log("Export already running — skipping this trigger.")
        return
    try:
        log("Starting export...")
        broadcast("progress", "Reading libraries…")
        proc = subprocess.Popen(
            [sys.executable, "-u", str(ROOT / "export.py")],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, bufsize=1, cwd=str(ROOT),
        )
        _export_proc = proc
        try:
            for line in proc.stdout:
                line = line.rstrip()
                if line:
                    log(f"  export: {line}")
                    broadcast("progress", line)
        finally:
            proc.wait()
            _export_proc = None
        if proc.returncode == 0:
            log("Export finished.")
            broadcast("reload", "1")
        else:
            log(f"Export FAILED (exit {proc.returncode})")
            broadcast("export-error", f"Export failed (exit {proc.returncode})")
    finally:
        _export_lock.release()


def needs_export():
    """Return True if data is missing or older than any source file."""
    data_file = PUBLIC / "data" / "books.json"
    if not data_file.exists():
        return True
    data_mtime = data_file.stat().st_mtime
    sources = [
        Path(CONFIG["libraries"]["series"]) / "metadata.db",
        Path(CONFIG["libraries"]["standalones"]) / "metadata.db",
        ROOT / "overrides.json",
        ROOT / "config.json",
        ROOT / "export.py",
    ]
    for src in sources:
        if src.exists() and src.stat().st_mtime > data_mtime:
            return True
    return False


def watch_loop():
    sources = [
        Path(CONFIG["libraries"]["series"]) / "metadata.db",
        Path(CONFIG["libraries"]["standalones"]) / "metadata.db",
        ROOT / "overrides.json",
        ROOT / "config.json",
        ROOT / "export.py",
    ]
    mtimes = {}
    for f in sources:
        try:
            if f.exists():
                mtimes[f] = f.stat().st_mtime
        except OSError:
            pass

    log("Watcher started. Monitoring:")
    for f in sources:
        log(f"  {f}")

    while True:
        time.sleep(2)
        changed = False
        for f in sources:
            try:
                if not f.exists():
                    continue
                m = f.stat().st_mtime
                if mtimes.get(f) != m:
                    time.sleep(2)  # wait for the write to settle
                    if f.stat().st_mtime == m:
                        mtimes[f] = m
                        changed = True
            except OSError as e:
                log(f"Watcher: could not stat {f}: {e}")

        if changed:
            log("Source changed, re-exporting...")
            try:
                export_library()
            except Exception as e:
                log(f"Export error: {e}")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(PUBLIC), **kw)

    def log_message(self, *a):
        pass  # quiet

    def handle_error(self, request, client_address):
        """Silence expected client-disconnect tracebacks."""
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError)):
            return
        super().handle_error(request, client_address)

    def end_headers(self):
        # Dev server: never let the browser cache JS/CSS/JSON, or the auto-reload can
        # come back with stale ES modules. (The SSE response sets its own headers.)
        if not getattr(self, "_is_sse", False):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _write(self, data: bytes):
        self.wfile.write(data)
        self.wfile.flush()

    def do_GET(self):
        if self.path == "/__sse":
            self.handle_sse()
            return
        return super().do_GET()

    def handle_sse(self):
        self._is_sse = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        q = queue.Queue()
        with sse_lock:
            sse_clients.append(q)

        try:
            self._write(b"event: connected\ndata: 1\n\n")
            while True:
                try:
                    event, data = q.get(timeout=25)
                    self._write(f"event: {event}\ndata: {data}\n\n".encode("utf-8"))
                except queue.Empty:
                    self._write(b": ping\n\n")  # keep-alive
        except OSError:
            # Client disconnected (browser tab closed, page reloaded, network blip)
            pass
        finally:
            with sse_lock:
                if q in sse_clients:
                    sse_clients.remove(q)


if __name__ == "__main__":
    if needs_export():
        log("Data missing or stale — running initial export...")
        export_library()

    threading.Thread(target=watch_loop, daemon=True).start()
    log(f"Serving http://localhost:{PORT} — watching libraries for changes.")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        if _export_proc and _export_proc.poll() is None:
            _export_proc.terminate()
        log("Shutting down.")