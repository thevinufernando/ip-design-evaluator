"""Minimal VCD reader: turns a Questa $dumpvars file into a compact waveform for the UI.

Questa dumps nets bit by bit ("p [15]", "p [14]", ...): those are merged back into buses.
Parameters, integers and the given helper names are left out.
"""
from __future__ import annotations

import re
from pathlib import Path

_UNITS = {"s": 1e15, "ms": 1e12, "us": 1e9, "ns": 1e6, "ps": 1e3, "fs": 1.0}
_SKIP_TYPES = {"parameter", "integer", "real", "realtime", "time", "event"}


def parse_vcd(path: Path, exclude: set[str] = frozenset(), drop_dup_ports: bool = True,
              max_signals: int = 40, max_changes: int = 4000) -> dict:
    """{timescale_fs, end_time, signals: [{id, name, scope, width, changes: [[t, value]]}]}

    Values: '0'/'1'/'x'/'z' for 1-bit signals, zero-padded hex strings for vectors ('x'/'z' if any
    bit is unknown). Times are in VCD units; `timescale_fs` converts them to femtoseconds."""
    text = path.read_text(encoding="ascii", errors="replace")
    head, _, body = text.partition("$enddefinitions")
    ts = re.search(r"\$timescale\s*(\d+)\s*(\w+)\s*\$end", head)
    timescale_fs = int(ts[1]) * _UNITS.get(ts[2], 1.0) if ts else 1e3

    scope: list[str] = []
    sigs: dict[str, dict] = {}                 # id -> signal
    order: list[str] = []
    whole: dict[str, list[str]] = {}           # code -> signal ids (whole-vector vars)
    bits: dict[str, list[tuple[str, int]]] = {}   # code -> [(bus id, bit index)]
    for tok in re.finditer(r"\$(scope|upscope|var)\b(.*?)\$end", head, re.S):
        kind, rest = tok[1], tok[2].split()
        if kind == "scope":
            scope.append(rest[1] if len(rest) > 1 else "?")
            continue
        if kind == "upscope":
            if scope:
                scope.pop()
            continue
        vtype, width, code, name = rest[0], int(rest[1]), rest[2], rest[3]
        ref = rest[4] if len(rest) > 4 else ""
        if vtype in _SKIP_TYPES or name in exclude:
            continue
        sc = ".".join(scope)
        sid = f"{sc}.{name}"
        m = re.fullmatch(r"\[(\d+)\]", ref)
        if m and width == 1:                    # one bit of a bit-blasted bus
            idx = int(m[1])
            sig = sigs.get(sid)
            if sig is None:
                sig = sigs[sid] = {"id": sid, "name": name, "scope": sc, "width": 0, "changes": [], "_bits": {}}
                order.append(sid)
            sig["width"] = max(sig["width"], idx + 1)
            sig["_bits"][idx] = "x"
            bits.setdefault(code, []).append((sid, idx))
        else:
            if sid not in sigs:
                sigs[sid] = {"id": sid, "name": name, "scope": sc, "width": width, "changes": []}
                order.append(sid)
            whole.setdefault(code, []).append(sid)

    # keep tb-level signals first, then the design; drop the DUT's copies of the tb nets
    top = order[0].rsplit(".", 1)[0] if order else ""
    tb_names = {sigs[i]["name"] for i in order if sigs[i]["scope"] == top}
    keep = [i for i in order if not (drop_dup_ports and sigs[i]["scope"] != top
                                     and sigs[i]["scope"].count(".") == top.count(".") + 1
                                     and sigs[i]["name"] in tb_names)][:max_signals]
    kept = set(keep)

    def emit(sig: dict, t: int, val: str) -> None:
        ch = sig["changes"]
        if (not ch or ch[-1][1] != val) and len(ch) < max_changes:
            ch.append([t, val])

    t = 0
    end = 0
    dirty: set[str] = set()

    def flush() -> None:
        for sid in dirty:
            sig = sigs[sid]
            b = sig["_bits"]
            vec = "".join(b.get(i, "x") for i in range(sig["width"] - 1, -1, -1))
            emit(sig, t, _hex(vec))
        dirty.clear()

    for line in body.splitlines():
        line = line.strip()
        if not line or line.startswith("$"):
            continue
        c = line[0]
        if c == "#":
            flush()
            t = int(line[1:])
            end = max(end, t)
            continue
        if c in "01xzXZ":
            val, code = c.lower(), line[1:]
            vec = None
        elif c in "bB":
            vec, _, code = line[1:].partition(" ")
            val = _hex(vec.lower())
        else:
            continue
        for sid in whole.get(code, ()):
            if sid in kept:
                emit(sigs[sid], t, val if sigs[sid]["width"] == 1 or vec is not None else _hex(val))
        for sid, idx in bits.get(code, ()):
            if sid in kept:
                sigs[sid]["_bits"][idx] = val
                dirty.add(sid)
    flush()

    out = []
    seen: set[tuple] = set()
    for sid in keep:
        sig = sigs[sid]
        sig.pop("_bits", None)
        fp = (sig["name"], sig["width"], tuple(tuple(c) for c in sig["changes"]))
        if fp in seen:          # a submodule's copy of a net shown higher up (same name, same values)
            continue
        seen.add(fp)
        if sig["width"] > 1:
            digits = (sig["width"] + 3) // 4
            sig["changes"] = [[tt, v.rjust(digits, "0") if v not in ("x", "z") else v] for tt, v in sig["changes"]]
        out.append(sig)
    return {"timescale_fs": timescale_fs, "end_time": end, "signals": out}


def _hex(bits: str) -> str:
    if any(ch in "xz" for ch in bits):
        return "x" if "x" in bits else "z"
    return format(int(bits, 2), "x") if bits else "0"
