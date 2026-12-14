#!/usr/bin/env python3
"""
Lightweight local server for TW/US Sector Monitor.
- Serves static frontend from public/
- GET  /api/health   -> health check
- GET  /api/config   -> read config/sectors.json
- POST /api/sectors  -> save updated config/sectors.json
- POST /api/refresh  -> re-fetch latest daily data via scripts/fetch_data.py
"""

import http.server
import json
import os
import socketserver
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
CONFIG_PATH = ROOT_DIR / "config" / "sectors.json"
FETCH_SCRIPT = ROOT_DIR / "scripts" / "fetch_data.py"
PORT = int(os.environ.get("PORT", "8765"))


class MonitorHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self):
        # Prevent stale JSON caching after data refreshes
        if self.path.startswith("/data/") or self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def _send_json(self, code: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            return self._send_json(200, {"ok": True})
        if parsed.path == "/api/config":
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
                return self._send_json(200, data)
            except Exception as exc:
                return self._send_json(500, {"ok": False, "error": str(exc)})
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            body = {}

        if parsed.path == "/api/refresh":
            market = body.get("market")
            cmd = [sys.executable, str(FETCH_SCRIPT)]
            if market in ("tw", "us"):
                cmd.append(market)
            try:
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
                ok = proc.returncode == 0
                return self._send_json(
                    200 if ok else 500,
                    {
                        "ok": ok,
                        "market": market or "all",
                        "stdout": proc.stdout[-2000:],
                        "stderr": proc.stderr[-2000:],
                    },
                )
            except Exception as exc:
                return self._send_json(500, {"ok": False, "error": str(exc)})

        if parsed.path == "/api/sectors":
            if "markets" not in body:
                return self._send_json(400, {"ok": False, "error": "Invalid config payload"})
            try:
                with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                    json.dump(body, f, ensure_ascii=False, indent=2)
                return self._send_json(200, {"ok": True})
            except Exception as exc:
                return self._send_json(500, {"ok": False, "error": str(exc)})

        return self._send_json(404, {"ok": False, "error": "Not found"})

    def log_message(self, format, *args):
        # Quiet static asset logs except errors and API calls
        msg = format % args
        if "/api/" in msg or " 404 " in msg or " 500 " in msg:
            sys.stderr.write(f"[server] {msg}\n")


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    with ReusableTCPServer(("127.0.0.1", PORT), MonitorHandler) as httpd:
        print(f"TW/US Sector Monitor running at http://127.0.0.1:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server.")


if __name__ == "__main__":
    main()
