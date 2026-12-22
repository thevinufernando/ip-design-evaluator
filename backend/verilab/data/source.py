"""Stored results of the source project, organised by block and design.

Everything here only READS below SOURCE_ROOT. Values come straight from the committed CSV/JSON
files; this module adds labels (design key, project, parsed config) but never re-derives
measured numbers.
"""
from __future__ import annotations

import json
import re
import subprocess
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

from ..config import SOURCE_ROOT
from .files import SourceFileMissing, parse_config, read_csv, read_json, read_text, rel, resolve

REGISTRY_PATH = Path(__file__).resolve().parents[1] / "registry.json"
# matrix multipliers: 'sa_3x3_w8_u' = design prefix, N x N, element width W, u(nsigned)/s(igned)
MAT_NAME = re.compile(r"^(?P<prefix>[a-z0-9_]+?)_(?P<n>\d+)x(?P=n)_w(?P<w>\d+)_(?P<sign>[us])(?:_(?P<suffix>[a-z0-9_]+))?$")
BOARD_NAME = re.compile(r"^(?P<prefix>[a-z0-9_]+?)_(?P<wa>\d+)x(?P<wb>\d+)_(?P<signs>[us]{2})(?:_(?P<suffix>[a-z0-9_]+))?$")
SERVABLE = {".svg", ".png", ".jpg", ".jpeg", ".gif", ".md", ".sv", ".svh", ".v", ".c", ".h", ".csv",
            ".json", ".tcl", ".sdc", ".py", ".txt"}


class NotFound(LookupError):
    pass


# --------------------------------------------------------------------------- registry
@lru_cache(maxsize=1)
def _registry_cached(mtime: int) -> dict:
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def registry() -> dict:
    return _registry_cached(REGISTRY_PATH.stat().st_mtime_ns)


def block_def(block: str) -> dict:
    for b in registry()["blocks"]:
        if b["id"] == block:
            return b
    raise NotFound(f"unknown block '{block}'")


def project_def(block: str, project: str) -> dict:
    for p in block_def(block)["projects"]:
        if p["id"] == project:
            return p
    raise NotFound(f"unknown project '{project}' in block '{block}'")


def _exists(relpath: str) -> bool:
    return resolve(relpath).exists()


# --------------------------------------------------------------------------- provenance
_meta_cache: dict[str, Any] = {"t": 0.0, "v": None}


def source_meta() -> dict:
    """Commit of the source project (read-only git queries; no `git status`, which may rewrite the index)."""
    if _meta_cache["v"] is not None and time.time() - _meta_cache["t"] < 30:
        return _meta_cache["v"]
    meta: dict[str, Any] = {"root": str(SOURCE_ROOT), "found": (SOURCE_ROOT / "README.md").is_file(),
                            "commit": None, "commit_short": None, "commit_date": None, "commit_subject": None}
    try:
        out = subprocess.run(["git", "-C", str(SOURCE_ROOT), "--no-optional-locks", "log", "-1",
                              "--format=%H%x1f%h%x1f%cI%x1f%s"], capture_output=True, text=True, timeout=10)
        if out.returncode == 0 and out.stdout.strip():
            h, hs, date, subj = out.stdout.strip().split("\x1f", 3)
            meta.update(commit=h, commit_short=hs, commit_date=date, commit_subject=subj)
    except (OSError, subprocess.TimeoutExpired):
        pass
    # stored numbers are read from the working tree: say so when it differs from the commit
    # (--no-optional-locks: a status query that never rewrites the source's index)
    try:
        out = subprocess.run(["git", "-C", str(SOURCE_ROOT), "--no-optional-locks", "status", "--porcelain",
                              "--untracked-files=normal"], capture_output=True, text=True, timeout=10)
        if out.returncode == 0:
            paths = [ln[3:].strip().strip('"') for ln in out.stdout.splitlines() if ln.strip()]
            meta["dirty"] = bool(paths)
            meta["dirty_paths"] = paths[:200]
    except (OSError, subprocess.TimeoutExpired):
        pass
    _meta_cache.update(t=time.time(), v=meta)
    return meta


# --------------------------------------------------------------------------- design attribution
def _matches(match: dict, row: dict, params: dict) -> bool:
    for k, v in match.items():
        if k == "revision":
            if row.get("revision") is not None and str(row["revision"]) != v:
                return False
            continue
        if v is None:                       # null = the parameter is absent (its default applies)
            if params.get(k) is not None:
                return False
            continue
        if str(params.get(k)) != v:
            return False
    return True


def design_for_params(block: str, project: str, row: dict, params: dict) -> str | None:
    for d in block_def(block)["designs"]:
        if d.get("project") != project:
            continue
        if any(_matches(m, row, params) for m in d.get("sweep_match", [{}])):
            return d["key"]
    return None


def parse_board_name(block: str, project: str, name: str) -> dict:
    """'probe_dad_32x32_uu' -> design 'dad', probe True, wa 32, wb 32, signs 'uu'."""
    mm = MAT_NAME.match(name)
    if mm:                                   # matrix: wa = wb = element width, n = matrix size
        w, sg = int(mm["w"]), mm["sign"] == "s"
        m = {"prefix": mm["prefix"], "wa": w, "wb": w, "signs": mm["sign"] * 2, "suffix": mm["suffix"]}
        extra = {"n": int(mm["n"])}
    else:
        m = BOARD_NAME.match(name)
        extra = {}
    if not m:
        return {"design": None}
    proj = project_def(block, project)
    prefix = m["prefix"]
    design = proj.get("board_prefixes", {}).get(prefix)
    # rule list (divider): {prefix, design} or {prefix, suffix, design}; a suffix rule wins over a plain one
    for rule in sorted(proj.get("board_names", []), key=lambda r: "suffix" not in r):
        if rule["prefix"] == prefix and rule.get("suffix") in (None, m["suffix"]):
            if "suffix" in rule and rule["suffix"] != m["suffix"]:
                continue
            design = rule["design"]
            break
    return {"design": design, "prefix": prefix, "probe": prefix.startswith("probe"),
            "wa": int(m["wa"]), "wb": int(m["wb"]), "signs": m["signs"],
            "a_signed": m["signs"][0] == "s", "b_signed": m["signs"][1] == "s", "suffix": m["suffix"], **extra}


# --------------------------------------------------------------------------- blocks
def discover_projects(folder: str) -> list[dict]:
    """Projects found on disk in a block folder (also ones not in the registry yet): a sub-folder with
    rtl/, sim/sim.json or results/. Lets the UI show a block that is being developed."""
    root = resolve(folder)
    out = []
    if not root.is_dir():
        return out
    for d in sorted(x for x in root.iterdir() if x.is_dir() and not x.name.startswith(".")):
        res = d / "results"
        has = {
            "rtl": sum(1 for _ in (d / "rtl").rglob("*.sv")) if (d / "rtl").is_dir() else 0,
            "sim_json": (d / "sim" / "sim.json").exists(),
            "sim_results": (res / "sim_summary.csv").exists(),
            "sweep": any(res.glob("quartus_sweep*.csv")) if res.is_dir() else False,
            "board_results": (res / "board_results.csv").exists(),
            "report": (d / "report" / "REPORT.md").exists(),
        }
        if has["rtl"] or has["sim_json"] or res.is_dir():
            sim_rows = len(read_csv(res / "sim_summary.csv")) if has["sim_results"] else 0
            out.append({"name": d.name, "folder": rel(d), **has, "sim_configs": sim_rows})
    return out


def blocks() -> list[dict]:
    """Blocks with a status: active (analysed designs), in_development (projects on disk, no analysis
    yet) or planned (nothing yet)."""
    out = []
    for b in registry()["blocks"]:
        has_data = _exists(b["summary"]) and bool(b["designs"])
        found = discover_projects(b["folder"]) if _exists(b["folder"]) else []
        status = "active" if has_data else "in_development" if found else "planned"
        meta = source_meta()
        pre = b["folder"].rstrip("/") + "/"
        uncommitted = any(x == pre or x.startswith(pre) for x in meta.get("dirty_paths", []))
        out.append({k: v for k, v in b.items() if k not in ("projects", "designs")} | {
            "status": status,
            "folder_exists": _exists(b["folder"]),
            "n_designs": len(b["designs"]),
            "projects": [p["id"] for p in b["projects"]],
            "discovered": found,
            "uncommitted": uncommitted,     # the block's files differ from the commit shown
        })
    return out


def designs(block: str) -> list[dict]:
    """Designs of a block (copies). 'color' is the UI colour (the dark-surface step), 'color_light' the
    HANDOFF figure colour of the same hue."""
    out = []
    for d in block_def(block)["designs"]:
        c = dict(d)
        c["color_light"] = d.get("color")
        c["color"] = d.get("color_dark") or d.get("color")
        out.append(c)
    return out


def summary(block: str) -> list[dict]:
    b = block_def(block)
    rows = read_csv(resolve(b["summary"]))
    colors = {d["key"]: d.get("color_dark") or d.get("color") for d in b["designs"]}
    for r in rows:
        r["color"] = colors.get(r.get("design"))
    return rows


def _project_rows(block: str, filename: str, project: str | None = None) -> list[tuple[dict, list[dict]]]:
    out = []
    for p in block_def(block)["projects"]:
        if project and p["id"] != project:
            continue
        f = resolve(f"{p['folder']}/results/{filename}")
        if f.exists():
            out.append((p, read_csv(f)))
    return out


def sweeps(block: str, project: str | None = None) -> list[dict]:
    rows = []
    for p in block_def(block)["projects"]:
        if project and p["id"] != project:
            continue
        for fn in p.get("sweeps", []):
            f = resolve(f"{p['folder']}/results/{fn}")
            if not f.exists():
                continue
            for r in read_csv(f):
                params = parse_config(r.get("config"))
                r.update(project=p["id"], sweep_file=fn, params=params,
                         design=design_for_params(block, p["id"], r, params))
                rows.append(r)
    return rows


def board_results(block: str, project: str | None = None) -> list[dict]:
    rows = []
    for p, data in _project_rows(block, "board_results.csv", project):
        for r in data:
            r.update(project=p["id"], **{f"parsed_{k}": v for k, v in parse_board_name(block, p["id"], r["name"]).items()})
            r["design"] = r.pop("parsed_design")
            rows.append(r)
    return rows


def _find_project_file(block: str, sub: str, name: str, project: str | None = None) -> tuple[dict, Path]:
    """results/<sub>/<name>.json of the block's projects. Names are not unique across projects (the
    delay probes of shift_and_add_core and array_multiplier share names): pass `project`; a name found in
    several projects without one is refused instead of silently returning the first match."""
    if not re.fullmatch(r"[A-Za-z0-9_\-]+", name):
        raise NotFound(f"bad name '{name}'")
    hits = []
    for p in block_def(block)["projects"]:
        if project and p["id"] != project:
            continue
        f = resolve(f"{p['folder']}/results/{sub}/{name}.json")
        if f.exists():
            hits.append((p, f))
    if not hits:
        raise NotFound(f"no {sub} record '{name}'{f' in project {project}' if project else ''} in block '{block}'")
    if len(hits) > 1:
        raise NotFound(f"'{name}' exists in several projects ({', '.join(p['id'] for p, _ in hits)}): give the project")
    return hits[0]


def board_record(block: str, name: str, project: str | None = None) -> dict:
    p, f = _find_project_file(block, "board", name, project)
    rec = dict(read_json(f))
    rec.pop("sof", None)                    # absolute build path: not useful to the UI
    rec.update(project=p["id"], **parse_board_name(block, p["id"], name))
    return rec


def delay_results(block: str, project: str | None = None) -> list[dict]:
    rows = []
    for p, data in _project_rows(block, "delay_results.csv", project):
        for r in data:
            info = parse_board_name(block, p["id"], r["name"])
            r.update(project=p["id"], design=info["design"], suffix=info.get("suffix"))
            rows.append(r)
    return rows


def _curve(points: dict) -> list[dict]:
    out = []
    for ns, v in points.items():
        n = v.get("n") or 0
        out.append({"ns": float(ns), "err": v.get("err"), "ref_err": v.get("ref_err"), "n": n,
                    "frac": (v["err"] / n) if n and v.get("err") is not None else None})
    return sorted(out, key=lambda x: x["ns"])


def delay_curve(block: str, name: str, project: str | None = None) -> dict:
    p, f = _find_project_file(block, "delay", name, project)
    rec = dict(read_json(f))
    rec["coarse"] = _curve(rec.get("coarse", {}))
    rec["fine"] = _curve(rec.get("fine", {}))
    rec.update(project=p["id"], **parse_board_name(block, p["id"], name))
    return rec


def sim_results(block: str, project: str | None = None) -> list[dict]:
    rows = []
    for p, data in _project_rows(block, "sim_summary.csv", project):
        for r in data:
            params = parse_config(r.get("params"))
            r.update(project=p["id"], params_parsed=params, design=design_for_params(block, p["id"], r, params))
            rows.append(r)
    return rows


def builds(block: str) -> list[dict]:
    """Every board configuration of the block: its parameters (board.json), whether its .sof exists
    (live runs use only existing bitstreams), its build cost/timing and its stored board result."""
    results = {r["name"]: r for r in board_results(block)}
    delays = {r["name"]: r for r in delay_results(block)}
    out = []
    for p in block_def(block)["projects"]:
        bj = resolve(f"{p['folder']}/scripts/board.json")
        if not bj.exists():
            continue
        spec = read_json(bj)
        bfile = resolve(f"{p['folder']}/{spec.get('builds_csv', 'results/board_builds.csv')}")
        bcost = {r["config"]: r for r in read_csv(bfile)} if bfile.exists() else {}
        for c in spec.get("configs", []):
            name = c["name"]
            sof = resolve(f"{p['folder']}/output_files/board/{name}.sof")
            cost = bcost.get(name, {})
            out.append({
                "name": name, "project": p["id"], "revision": spec.get("revision"),
                "params": {k: v for k, v in c.items() if k != "name"},
                **parse_board_name(block, p["id"], name),
                "probe": bool(c.get("PROBE")),
                "sof_available": sof.exists(),
                "sof": rel(sof) if sof.exists() else None,
                "build_status": cost.get("status"),
                "build_le": cost.get("le_total"), "build_fmax_mhz": cost.get("fmax_slow_85c_mhz"),
                "build_worst_slack_ns": cost.get("worst_slack_ns"),
                "has_board_result": name in results, "has_delay_result": name in delays,
            })
    return out


def verification(block: str) -> dict:
    sims = sim_results(block)
    board = board_results(block)
    delay = delay_results(block)
    per_project: dict[str, dict] = {}
    for r in sims:
        d = per_project.setdefault(r["project"], {"sim_configs": 0, "sim_pass": 0, "sim_vectors": 0, "sim_errors": 0})
        d["sim_configs"] += 1
        d["sim_pass"] += r.get("status") == "PASS"
        d["sim_vectors"] += r.get("vectors") or 0
        d["sim_errors"] += r.get("errors") or 0
    units = block_def(block).get("verification_units") or {}
    json_count = units.get("board_json_count")        # matrix: products counted in results/board/<name>.json

    def board_count(r: dict) -> int:
        if json_count:
            try:
                return int(board_record(block, r["name"], r["project"]).get(json_count) or 0)
            except NotFound:
                return 0
        return r.get("vectors_checked") or 0
    for r in board:
        r["_count"] = board_count(r)
        d = per_project.setdefault(r["project"], {})
        d["board_configs"] = d.get("board_configs", 0) + 1
        d["board_vectors"] = d.get("board_vectors", 0) + r["_count"]
        d["board_rows"] = d.get("board_rows", 0) + (r.get("vectors_checked") or 0)
        d["board_errors"] = d.get("board_errors", 0) + (r.get("errors") or 0)
    for r in delay:
        d = per_project.setdefault(r["project"], {})
        d["delay_probes"] = d.get("delay_probes", 0) + 1
    totals = {
        "sim_configs": len(sims),
        "sim_pass": sum(r.get("status") == "PASS" for r in sims),
        "sim_vectors": sum(r.get("vectors") or 0 for r in sims),
        "sim_errors": sum(r.get("errors") or 0 for r in sims),
        "board_configs": len(board),
        "board_vectors": sum(r["_count"] for r in board),
        "board_errors": sum(r.get("errors") or 0 for r in board),
        "delay_probes": len(delay),
        "delay_fail": sum(r.get("status") != "PASS" for r in delay),
    }
    if block_def(block).get("software_results"):
        sw = software_baseline(block)
        col = block_def(block)["software_results"].get("count_column", "vectors")
        totals["sw_vectors"] = sum(r.get(col) or 0 for r in sw)
        totals["sw_errors"] = sum(r.get("errors") or 0 for r in sw)
        totals["sw_routines"] = len(sw)
    return {"totals": totals, "per_project": per_project,
            "units": {"sim": units.get("sim", "vectors"), "board": units.get("board", "results"), "sw": units.get("sw", "results")}}


# --------------------------------------------------------------------------- software baseline
def _sw() -> dict:
    return registry()["software"]


def _sw_file(block: str, kind: str) -> Path:
    """Software result file of a block: kind = baseline | raw | vs_hw (registry blocks[].software_results)."""
    files = block_def(block).get("software_results")
    if not files:
        raise NotFound(f"block '{block}' has no software baseline")
    return resolve(f"{_sw()['results']}/{files[kind]}")


def software_baseline(block: str = "multiplier") -> list[dict]:
    return read_csv(_sw_file(block, "baseline"))


def software_raw(name: str | None = None, block: str = "multiplier") -> list[dict]:
    rows = read_csv(_sw_file(block, "raw"))
    return [r for r in rows if name is None or r["name"] == name]


def software_vs_hw(block: str = "multiplier") -> list[dict]:
    return read_csv(_sw_file(block, "vs_hw"))


def _num(s: str) -> float:
    return float(s.replace(",", ""))


def nios_system() -> dict:
    """Cost and Fmax of the Nios V/m system, parsed from the Quartus reports of the source project."""
    sw = _sw()
    out: dict[str, Any] = {"source": {}}
    fs = resolve(sw["fit_summary"])
    if fs.exists():
        t = read_text(fs)
        for key, pat in (("le", r"Total logic elements : ([\d,]+)"), ("registers", r"Total registers : ([\d,]+)"),
                         ("memory_bits", r"Total memory bits : ([\d,]+)"), ("device", r"Device : (\S+)")):
            m = re.search(pat, t)
            if m:
                out[key] = m[1] if key == "device" else int(_num(m[1]))
        out["source"]["fit_summary"] = sw["fit_summary"]
    fr = resolve(sw["fit_report"])
    if fr.exists():
        m = re.search(r"; M9Ks\s+; (\d+) / (\d+)", read_text(fr))
        if m:
            out["m9k"] = int(m[1])
            out["source"]["fit_report"] = sw["fit_report"]
    sta = resolve(sw["sta_report"])
    if sta.exists():
        t = read_text(sta)
        i = t.find("; Slow 1200mV 85C Model Fmax Summary")       # the panel, not the table of contents
        m = re.search(r";\s*([\d.]+) MHz\s*;\s*[\d.]+ MHz\s*;\s*CLOCK_50", t[i:]) if i >= 0 else None
        if m:
            out["fmax_mhz"] = float(m[1])
            out["source"]["sta_report"] = sw["sta_report"]
    return out


# --------------------------------------------------------------------------- reports and files
def report_kind(path: str) -> str:
    """overview (a README), analysis (cross-design ANALYSIS_REPORT), software (the Nios V baseline) or design."""
    name = Path(path).name
    if name == "README.md":
        return "overview"
    if name == "ANALYSIS_REPORT.md":
        return "analysis"
    if path.startswith(_sw()["folder"] + "/"):
        return "software"
    return "design"


def reports() -> list[dict]:
    return [r | {"available": _exists(r["path"]), "kind": report_kind(r["path"])} for r in registry()["reports"]]


def _doc(relpath: str) -> dict:
    f = resolve(relpath)
    if f.suffix.lower() != ".md" or not f.is_file():
        raise NotFound(f"no markdown document '{relpath}' in the design project")
    if f.name == "CLAUDE.md" or ".git" in Path(relpath).parts:
        raise NotFound(f"not a servable document: {relpath}")
    text = read_text(f)
    base = Path(relpath).parent.as_posix()
    title = next((ln.lstrip("# ").strip() for ln in text.splitlines() if ln.startswith("# ")), Path(relpath).name)
    return {"path": Path(relpath).as_posix(), "markdown": text, "base": "" if base == "." else base, "doc_title": title,
            "modified": f.stat().st_mtime, "bytes": f.stat().st_size}


def report(report_id: str) -> dict:
    for r in registry()["reports"]:
        if r["id"] == report_id:
            if not _exists(r["path"]):
                raise NotFound(f"report file missing: {r['path']}")
            return r | {"kind": report_kind(r["path"])} | _doc(r["path"])
    raise NotFound(f"unknown report '{report_id}'")


def document(relpath: str) -> dict:
    """Any markdown file of the design project (a link from a report to a README that is not registered);
    'report_id' names the registered report of the same file, if there is one."""
    d = _doc(relpath)
    rid = next((r["id"] for r in registry()["reports"] if r["path"] == d["path"]), None)
    return d | {"id": rid, "title": d["doc_title"], "kind": report_kind(d["path"]), "report_id": rid}


def figures(block: str) -> list[dict]:
    out = []
    folders = [block_def(block)["figures"]] + [f"{p['folder']}/report/figures" for p in block_def(block)["projects"]]
    if block_def(block).get("software_results"):
        folders.append(f"{_sw()['folder']}/report/figures")
    for folder in folders:
        d = resolve(folder)
        if d.is_dir():
            out += [{"path": rel(f), "name": f.stem, "folder": folder} for f in sorted(d.glob("*.svg"))]
    return out


def source_file(relpath: str) -> Path:
    """A file of the source project the UI may display (figures, RTL, C, reports, data)."""
    f = resolve(relpath)
    if f.suffix.lower() not in SERVABLE or not f.is_file():
        raise NotFound(f"not a servable source file: {relpath}")
    parts = set(Path(relpath).parts)
    if parts & {".git", "db", "incremental_db", "output_files", "work", ".claude"} or f.name == "CLAUDE.md":
        raise NotFound(f"not a servable source file: {relpath}")
    return f


__all__ = ["NotFound", "SourceFileMissing"]
