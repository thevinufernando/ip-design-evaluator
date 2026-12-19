"""Design Explorer data: explanation text from the design project's reports and RTL, and the tree
reduction schedule from its tree_schedule.py model (imported by path, read-only)."""
from __future__ import annotations

import importlib.util
import re
import sys
from functools import lru_cache
from pathlib import Path

from . import source as src
from .files import read_text, resolve

TREE_SCRIPT = "multiplier/tree_multiplier/scripts/tree_schedule.py"


def report_sections(markdown: str, headings: list[str]) -> list[dict]:
    """Sections whose heading text starts with one of `headings` (e.g. '2. Design under test'),
    each up to the next heading of the same or a higher level."""
    lines = markdown.splitlines()
    out = []
    for want in headings:
        for i, ln in enumerate(lines):
            m = re.match(r"^(#{2,4})\s+(.*)$", ln)
            if m and m.group(2).strip().startswith(want):
                level = len(m.group(1))
                body = []
                for nxt in lines[i + 1:]:
                    m2 = re.match(r"^(#{1,4})\s", nxt)
                    if m2 and len(m2.group(1)) <= level:
                        break
                    body.append(nxt)
                out.append({"heading": m.group(2).strip(), "markdown": "\n".join(body).strip()})
                break
    return out


def header_comment(path: Path) -> str:
    """Leading comment block of an RTL (//) or C (/* */) file: its description and ASCII diagrams."""
    text = read_text(path)
    if path.suffix in (".c", ".h"):
        m = re.match(r"\s*/\*(.*?)\*/", text, re.S)
        if not m:
            return ""
        lines = [re.sub(r"^\s*\* ?", "", ln) for ln in m.group(1).splitlines()]
        return "\n".join(x for x in lines if not re.fullmatch(r"[=\-]{10,}", x.strip())).strip()
    out = []
    for ln in read_text(path).splitlines():
        s = ln.rstrip()
        if s.startswith("//"):
            out.append(s[2:][1:] if s[2:].startswith(" ") else s[2:])
        elif out and not s.strip():
            break
        elif out:
            break
    text = "\n".join(x for x in out if not re.fullmatch(r"[=\-]{10,}", x.strip()))
    return text.strip()


def explain(block: str, key: str) -> dict:
    d = next((x for x in src.designs(block) if x["key"] == key), None)
    if d is None:
        raise src.NotFound(f"unknown design '{key}'")
    rep = next((r for r in src.registry()["reports"] if r["id"] == d.get("report")), None)
    sections = []
    if rep and resolve(rep["path"]).exists():
        sections = report_sections(read_text(resolve(rep["path"])), d.get("explain", []))
    files = [f for f in (d.get("rtl") or d.get("sources") or []) if resolve(f).exists()]
    main_comment = header_comment(resolve(files[0])) if files else ""
    return {"design": key, "label": d["label"], "kind": d["kind"], "principle": d.get("principle"),
            "color": d.get("color"), "model": d.get("model"),
            "report": None if not rep else {"id": rep["id"], "title": rep["title"], "path": rep["path"]},
            "sections": sections, "files": files, "rtl_comment": main_comment}


@lru_cache(maxsize=1)
def _tree_module(mtime: int):
    spec = importlib.util.spec_from_file_location("verilab_src_tree_schedule", resolve(TREE_SCRIPT))
    mod = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(mod)
    return mod


def tree_schedule(wm: int, wq: int, tree: str, signed: bool = False) -> dict:
    if tree not in ("wallace", "dadda"):
        raise src.NotFound("tree must be wallace or dadda")
    if not (2 <= wm <= 64 and 2 <= wq <= 64):
        raise src.NotFound("widths 2..64 for the dot-diagram view")
    f = resolve(TREE_SCRIPT)
    if not f.exists():
        raise src.NotFound(f"{TREE_SCRIPT} not found in the design project")
    mod = _tree_module(f.stat().st_mtime_ns)
    stages = mod.schedule(wm, wq, tree, signed, signed)
    st = mod.stats(wm, wq, tree, signed, signed)
    return {"wm": wm, "wq": wq, "tree": tree, "signed": signed, "source": TREE_SCRIPT,
            "stages": [{"heights": h, "fa": fa, "ha": ha} for h, fa, ha in stages],   # column 0 = LSB
            "stats": st}
