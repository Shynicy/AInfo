#!/usr/bin/env python3
"""Automated sanity, static integrity, and HTTP smoke tests for AInfo."""

from __future__ import annotations

import json
import py_compile
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765"

REQUIRED_FILES = [
    "index.html",
    "manifest.json",
    "sw.js",
    "server.py",
    "README.md",
    "assets/icon.svg",
    "assets/icon-maskable.svg",
    "css/styles.css",
    "js/app.js",
    "js/utils/format.js",
    "js/data/presets.js",
    "js/data/models.js",
    "js/engine/scoring.js",
    "js/engine/sync.js",
    "js/state/store.js",
    "js/components/sidebar.js",
    "js/components/rankingView.js",
    "js/components/matrixView.js",
    "js/components/scatterView.js",
    "js/components/compareView.js",
    "js/components/detailModal.js",
    "js/components/editorModal.js",
]


def check_files() -> None:
    missing = [rel for rel in REQUIRED_FILES if not (ROOT / rel).is_file()]
    assert not missing, f"Missing required files: {missing}"
    py_compile.compile(str(ROOT / "server.py"), doraise=True)
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["short_name"] == "AInfo"
    assert manifest["display"] == "standalone"
    assert len(manifest["icons"]) >= 2
    print(f"[OK] {len(REQUIRED_FILES)} files present, server.py compiles, manifest.json valid.")


def check_es_imports() -> None:
    js_files = sorted(ROOT.rglob("*.js"))
    exports_by_file: dict[Path, set[str]] = {}
    for f in js_files:
        text = f.read_text(encoding="utf-8")
        exports_by_file[f.resolve()] = set(
            re.findall(r"export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)", text)
        )

    errors: list[str] = []
    for f in js_files:
        text = f.read_text(encoding="utf-8")
        for m in re.finditer(r"import\s+\{([^}]+)\}\s+from\s+['\"]([^'\"]+)['\"]", text):
            names = [n.strip().split(" as ")[0].strip() for n in m.group(1).split(",") if n.strip()]
            rel = m.group(2)
            target = (f.parent / rel).resolve()
            if not target.is_file():
                errors.append(f"{f.name}: missing import file {rel}")
                continue
            target_exps = exports_by_file.get(target, set())
            for n in names:
                if n not in target_exps:
                    errors.append(f"{f.name}: symbol '{n}' not exported by {rel}")

    assert not errors, f"ES module import/export errors: {errors}"
    print(f"[OK] ES module imports/exports verified across {len(js_files)} JS files.")


def check_models_dataset() -> None:
    models_src = (ROOT / "js/data/models.js").read_text(encoding="utf-8")
    blocks = re.split(r"\n  \{\n    id: ", models_src)[1:]
    assert len(blocks) == 18, f"Expected 18 curated models, found {len(blocks)}"

    for blk in blocks:
        mid = re.search(r"^'([^']+)'", blk).group(1)
        sup_match = re.search(r"supportedLevels:\s*\[([^\]]+)\]", blk)
        assert sup_match, f"{mid}: missing supportedLevels"
        sup = re.findall(r"'([a-z]+)'", sup_match.group(1))
        levels: dict[str, tuple[float, ...]] = {}
        for lv in ["low", "medium", "high", "xhigh"]:
            m = re.search(
                rf"{lv}:\s*\{{\s*reasoningDepth:\s*([\d.]+),\s*coding:\s*([\d.]+),\s*generalQuality:\s*([\d.]+),\s*ttftSec:\s*([\d.]+),\s*tokensPerSec:\s*([\d.]+),\s*thinkingMultiplier:\s*([\d.]+)\s*\}}",
                blk,
            )
            if m:
                levels[lv] = tuple(float(x) for x in m.groups())

        assert set(sup) == set(levels.keys()), f"{mid}: supportedLevels {sup} != levels {list(levels.keys())}"
        order = [lv for lv in ["low", "medium", "high", "xhigh"] if lv in levels]
        for a, b in zip(order, order[1:]):
            la, lb = levels[a], levels[b]
            assert lb[0] > la[0], f"{mid}: reasoningDepth not rising {a}->{b}"
            assert lb[1] > la[1], f"{mid}: coding not rising {a}->{b}"
            assert lb[2] > la[2], f"{mid}: generalQuality not rising {a}->{b}"
            assert lb[3] > la[3], f"{mid}: ttftSec not rising {a}->{b}"
            assert lb[5] > la[5], f"{mid}: thinkingMultiplier not rising {a}->{b}"

    print(f"[OK] {len(blocks)} curated models schema and monotonicity verified.")


def check_dom_ids() -> None:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    html_ids = set(re.findall(r'id="([^"]+)"', html))
    app_js = (ROOT / "js/app.js").read_text(encoding="utf-8")
    dynamic_ids = {"sb-search"}
    for m in re.finditer(r"getElementById\(['\"]([^'\"]+)['\"]\)", app_js):
        gid = m.group(1)
        if gid not in dynamic_ids:
            assert gid in html_ids, f"js/app.js references missing HTML id: {gid}"
    print("[OK] All static DOM IDs referenced by js/app.js exist in index.html.")


def check_http() -> None:
    checks = [
        ("/", "text/html"),
        ("/manifest.json", "application/json"),
        ("/css/styles.css", "text/css"),
        ("/js/app.js", "javascript"),
        ("/assets/icon.svg", "image/svg+xml"),
        ("/api/health", "application/json"),
    ]
    for path, expected_ct in checks:
        with urllib.request.urlopen(f"{BASE_URL}{path}", timeout=5) as resp:
            assert resp.status == 200, f"{path} returned HTTP {resp.status}"
            ct = resp.headers.get("Content-Type", "")
            assert expected_ct in ct, f"{path} unexpected Content-Type: {ct!r}"
            body = resp.read()
            assert len(body) > 20, f"{path} returned unexpectedly short body"
            if path == "/api/health":
                data = json.loads(body.decode("utf-8"))
                assert data.get("ok") is True and data.get("app") == "AInfo"

    # Also verify OpenRouter sync endpoint responds cleanly with valid JSON ({ ok: bool })
    try:
        with urllib.request.urlopen(f"{BASE_URL}/api/sync/openrouter", timeout=15) as resp:
            assert resp.status == 200, f"/api/sync/openrouter returned HTTP {resp.status}"
            data = json.loads(resp.read().decode("utf-8"))
            assert data.get("ok") is True and isinstance(data.get("models"), list)
            sync_msg = f"200 OK ({len(data['models'])} models)"
    except urllib.error.HTTPError as exc:
        assert exc.code == 502, f"/api/sync/openrouter unexpected HTTP {exc.code}"
        data = json.loads(exc.read().decode("utf-8"))
        assert data.get("ok") is False
        sync_msg = "502 clean offline fallback"

    print(f"[OK] All HTTP endpoints, MIME types, and /api/sync/openrouter ({sync_msg}) verified on {BASE_URL}.")


if __name__ == "__main__":
    check_files()
    check_es_imports()
    check_models_dataset()
    check_dom_ids()
    if "--http" in sys.argv:
        url_arg = next((a for a in sys.argv[1:] if a.startswith("http")), "http://127.0.0.1:8765")
        BASE_URL = url_arg
        check_http()
