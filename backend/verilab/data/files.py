"""Cached, read-only CSV/JSON/text readers. A file is re-read only when its mtime or size changes,
so new results in the source project appear without restarting the app."""
from __future__ import annotations

import csv
import json
import re
import threading
from pathlib import Path
from typing import Any, Callable

from ..config import SOURCE_ROOT

_NUM = re.compile(r"^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$")
_INT = re.compile(r"^[-+]?\d+$")
# Columns that look numeric but are identifiers, hex strings or times: never coerce.
STR_COLS = frozenset({"name", "config", "params", "timestamp", "variant", "a", "b", "p", "expected",
                      "revision", "status", "label", "design", "kind", "impl", "testbench", "probe_ref"})

_cache: dict[tuple[str, str], tuple[tuple[int, int], Any]] = {}
_lock = threading.Lock()


class SourceFileMissing(FileNotFoundError):
    pass


def resolve(rel: str | Path) -> Path:
    """Resolve a path relative to SOURCE_ROOT and refuse anything that escapes it."""
    p = (SOURCE_ROOT / rel).resolve()
    if p != SOURCE_ROOT and SOURCE_ROOT not in p.parents:
        raise PermissionError(f"path outside the source project: {rel}")
    return p


def rel(p: Path) -> str:
    return p.resolve().relative_to(SOURCE_ROOT).as_posix()


def coerce(col: str, v: str | None) -> Any:
    if v is None:
        return None
    v = v.strip()
    if v == "":
        return None
    if col in STR_COLS or not _NUM.match(v):
        return v
    return int(v) if _INT.match(v) else float(v)


def _cached(p: Path, kind: str, load: Callable[[Path], Any]) -> Any:
    try:
        st = p.stat()
    except FileNotFoundError:
        raise SourceFileMissing(rel(p) if SOURCE_ROOT in p.parents else str(p)) from None
    stamp = (st.st_mtime_ns, st.st_size)
    key = (str(p), kind)
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] == stamp:
            return hit[1]
    val = load(p)
    with _lock:
        _cache[key] = (stamp, val)
    return val


def read_csv(path: Path) -> list[dict[str, Any]]:
    def load(p: Path) -> list[dict[str, Any]]:
        with open(p, encoding="utf-8", newline="") as f:
            return [{k: coerce(k, v) for k, v in row.items() if k is not None} for row in csv.DictReader(f)]
    return [dict(r) for r in _cached(path, "csv", load)]   # shallow copies: callers may add fields


def read_json(path: Path) -> Any:
    return _cached(path, "json", lambda p: json.loads(p.read_text(encoding="utf-8")))


def read_text(path: Path) -> str:
    return _cached(path, "text", lambda p: p.read_text(encoding="utf-8", errors="replace"))


def parse_config(s: str | None) -> dict[str, Any]:
    """'WA=32;WB=32;TREE=1' -> {'WA': 32, 'WB': 32, 'TREE': 1}"""
    out: dict[str, Any] = {}
    for kv in (s or "").split(";"):
        if "=" in kv:
            k, v = kv.split("=", 1)
            out[k.strip()] = coerce(k.strip(), v)
    return out
