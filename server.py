#!/usr/bin/env python3
"""
AInfo local server (zero external dependencies, Python 3 stdlib).
Serves the ES-module PWA static app with explicit MIME types and provides
a CORS-safe /api/sync/openrouter proxy for optional live model updates.
"""

from __future__ import annotations

import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

APP_DIR = Path(__file__).resolve().parent
OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"
RELEVANT_PREFIXES = (
    "anthropic/",
    "google/",
    "openai/",
    "deepseek/",
    "x-ai/",
    "meta-llama/",
    "meta/",
)

MIME_OVERRIDES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
}

for ext, mtype in MIME_OVERRIDES.items():
    mimetypes.add_type(mtype, ext)


class AInfoHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def guess_type(self, path: str) -> str:
        ext = Path(path).suffix.lower()
        if ext in MIME_OVERRIDES:
            return MIME_OVERRIDES[ext]
        return super().guess_type(path)

    def end_headers(self) -> None:
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(
                {
                    "ok": True,
                    "app": "AInfo",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                }
            )
            return

        if parsed.path == "/api/sync/openrouter":
            self._handle_openrouter_sync()
            return

        # Clean fallback to index.html only for SPA-style routes without file extensions
        if parsed.path not in ("/", "") and "." not in Path(parsed.path).name:
            target = APP_DIR / parsed.path.lstrip("/")
            if not target.exists():
                self.path = "/index.html"

        super().do_GET()

    def _handle_openrouter_sync(self) -> None:
        req = urllib.request.Request(
            OPENROUTER_MODELS_URL,
            headers={
                "User-Agent": "AInfo/1.0 (Local AI Model Comparator)",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as exc:
            self._send_json(
                {
                    "ok": False,
                    "error": f"OpenRouter ha risposto con errore HTTP {exc.code}.",
                },
                status=HTTPStatus.BAD_GATEWAY,
            )
            return
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            self._send_json(
                {
                    "ok": False,
                    "error": f"Impossibile raggiungere OpenRouter: {exc}",
                },
                status=HTTPStatus.BAD_GATEWAY,
            )
            return

        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            self._send_json(
                {
                    "ok": False,
                    "error": f"Risposta JSON non valida da OpenRouter: {exc}",
                },
                status=HTTPStatus.BAD_GATEWAY,
            )
            return

        raw_models = data.get("data", []) if isinstance(data, dict) else []
        filtered = []
        for item in raw_models:
            if not isinstance(item, dict):
                continue
            mid = str(item.get("id", ""))
            if not any(mid.startswith(prefix) for prefix in RELEVANT_PREFIXES):
                continue
            filtered.append(
                {
                    "id": mid,
                    "name": item.get("name", mid),
                    "created": item.get("created"),
                    "context_length": item.get("context_length"),
                    "pricing": item.get("pricing") or {},
                    "top_provider": item.get("top_provider") or {},
                    "architecture": item.get("architecture") or {},
                }
            )

        self._send_json(
            {
                "ok": True,
                "fetchedAt": datetime.now(timezone.utc).isoformat(),
                "count": len(filtered),
                "models": filtered,
            }
        )

    def log_message(self, format: str, *args) -> None:
        if os.environ.get("AINFO_QUIET") == "1":
            return
        super().log_message(format, *args)


def main() -> None:
    port_raw = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("PORT", "8765")
    try:
        port = int(port_raw)
    except ValueError:
        print(f"Porta non valida: {port_raw}", file=sys.stderr)
        sys.exit(1)

    host = os.environ.get("HOST", "127.0.0.1")
    server = ThreadingHTTPServer((host, port), AInfoHandler)
    print(f"AInfo attivo su http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArresto AInfo...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
