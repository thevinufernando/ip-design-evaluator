"""Race planning: the same operands on several designs and targets at once.

For every selected design and target it returns either the plan of the live run or the error that
prevents it (e.g. no board build fits), plus the STORED reference at the operand width from the
analysis summary (board latency in cycles at 50 MHz, measured or derived, and the own-Fmax figures).
The runs themselves are ordinary jobs (board.multiply / sim.multiply / nios.multiply, and the
board.divide / sim.divide / nios.divide kinds for the divider: registry blocks[].race_jobs).
"""
from __future__ import annotations

from ..data import source as src
from ..jobs import JobError
from . import board, nios, sim
from .numbers import OperandError, min_width, parse_int
from .ops import op as block_op

TARGETS = ("board", "sim", "nios")
STORED_KEYS = ("board_latency_cycles", "board_ii_cycles", "board_source", "meets_50mhz", "fit", "le",
               "fmax_mhz", "latency_ns", "throughput_mops", "throughput_mdivs")
JOB_VERB = {"multiplier": "multiply", "divider": "divide"}


def _try(fn, params: dict) -> dict:
    try:
        return {"ok": True, "plan": fn(params)}
    except JobError as e:
        return {"ok": False, "error": e.as_dict()}


def plan(params: dict) -> dict:
    block = str(params.get("block") or "multiplier")
    o = block_op(block)
    try:
        a = parse_int(params.get("a"), o.names[0])
        b = parse_int(params.get("b"), o.names[1])
    except OperandError as e:
        raise JobError(e.code, str(e)) from e
    signed = a < 0 or b < 0
    need = max(min_width(a, signed), min_width(b, signed))
    widths = src.block_def(block)["widths"]
    w = next((x for x in widths if x >= need), None)
    if w is None:
        raise JobError("too_large", f"The operands need {need} bits; the {block}s go up to {widths[-1]} bits")
    targets = [t for t in params.get("targets") or [] if t in TARGETS]
    if not targets:
        raise JobError("bad_input", "Choose at least one target (board, simulator or Nios V)")
    all_designs = {d["key"]: d for d in src.designs(block)}
    keys = [k for k in params.get("designs") or [] if k in all_designs]
    if not keys and "nios" not in targets:
        raise JobError("bad_input", "Choose at least one design")
    summary = {(r["design"], r["width"]): r for r in src.summary(block)}
    common = {"block": block, "a": str(a), "b": str(b)}

    lanes = []
    for k in keys:
        d = all_designs[k]
        if d["kind"] == "sw":
            continue                                    # software lanes come from the Nios target
        s = summary.get((k, w))
        lane = {"design": k, "label": d["label"], "kind": d["kind"], "color": d.get("color"), "width": w,
                "stored": {x: s.get(x) for x in STORED_KEYS} if s else None, "targets": {}}
        if "board" in targets:
            lane["targets"]["board"] = _try(board.plan, {**common, "design": k, "burst": params.get("burst", False)})
        if "sim" in targets:
            lane["targets"]["sim"] = _try(sim.plan, {**common, "design": k, "trace": False})
        lanes.append(lane)
    software = None
    if "nios" in targets:
        software = _try(nios.plan, common)
        if software["ok"]:
            for name in software["plan"]["routines"]:
                key = f"{name.split('_')[0]}_sw"          # c_s16 -> c_sw, sa_u8 -> sa_sw, sd_s16 -> sd_sw
                s = summary.get((key, w))
                d = all_designs.get(key, {})
                lanes.append({"design": key, "label": d.get("label", name), "kind": "sw", "color": d.get("color"),
                              "routine": name, "width": w, "stored": {x: s.get(x) for x in STORED_KEYS} if s else None,
                              "targets": {"nios": {"ok": True, "plan": None}}})
    verb = JOB_VERB[block]
    return {"block": block, "symbol": o.symbol, "jobs": {t: f"{t}.{verb}" for t in TARGETS},
            "a": str(a), "b": str(b), "width": w, "signed": signed, "targets": targets, "lanes": lanes,
            "nios": software, "clock_mhz": src.registry()["device"]["clock_mhz"]}


def plan_matrix(params: dict) -> dict:
    """Race of one matrix pair (same N, elements and width for every lane). Hardware lanes per design
    (board and/or Questa), software lanes mm_sw / mmn_sw from one Nios job; stored row at N x N x W."""
    from . import matrix as M
    q = M.parse(params)
    n, w, sg = q["n"], q["w"], q["signed"]
    targets = [t for t in params.get("targets") or [] if t in TARGETS]
    if not targets:
        raise JobError("bad_input", "Choose at least one target (board, simulator or Nios V)")
    all_designs = {d["key"]: d for d in src.designs("matrix")}
    keys = [k for k in params.get("designs") or [] if k in all_designs]
    if not keys and "nios" not in targets:
        raise JobError("bad_input", "Choose at least one design")
    summary = {(r["design"], r["n"], r["width"], int(r.get("signed") or 0)): r for r in src.summary("matrix")}
    stored_keys = STORED_KEYS + ("board_mmat_per_s", "mmat_per_s", "gmac_per_s")
    common = {"n": n, "a": params.get("a"), "b": params.get("b"), "signed": params.get("signed"), "width": params.get("width")}
    lanes = []
    for k in keys:
        d = all_designs[k]
        if d["kind"] == "sw":
            continue
        s = summary.get((k, n, w, int(sg)))
        lane = {"design": k, "label": d["label"], "kind": d["kind"], "color": d.get("color"), "width": w, "n": n,
                "stored": {x: s.get(x) for x in stored_keys} if s else None, "targets": {}}
        if "board" in targets:
            lane["targets"]["board"] = _try(M.board_plan, {**common, "design": k, "burst": params.get("burst", False)})
        if "sim" in targets:
            lane["targets"]["sim"] = _try(M.sim_plan, {**common, "design": k, "trace": False})
        lanes.append(lane)
    software = None
    if "nios" in targets:
        software = _try(nios.plan_matrix, common)
        if software["ok"]:
            for name in software["plan"]["routines"]:
                key = f"{name.split('_')[0]}_sw"          # mm_s8_3 -> mm_sw, mmn_s8_3 -> mmn_sw
                s = summary.get((key, n, w, int(sg)))
                d = all_designs.get(key, {})
                lanes.append({"design": key, "label": d.get("label", name), "kind": "sw", "color": d.get("color"),
                              "routine": name, "width": w, "n": n, "stored": {x: s.get(x) for x in stored_keys} if s else None,
                              "targets": {"nios": {"ok": True, "plan": None}}})
    return {"block": "matrix", "symbol": "×", "jobs": {"board": "board.matmul", "sim": "sim.matmul", "nios": "nios.matmul"},
            "a": q["a"], "b": q["b"], "n": n, "width": w, "signed": sg, "targets": targets, "lanes": lanes,
            "nios": software, "clock_mhz": src.registry()["device"]["clock_mhz"]}
