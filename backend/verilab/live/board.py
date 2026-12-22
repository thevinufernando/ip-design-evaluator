"""Live multiplication / division on the DE0-Nano with an already-built bench bitstream.

plan()   : block + operands + design -> the smallest built .sof that holds them (or a JobError that says why not)
runner   : check board -> program (skipped if already loaded) -> JTAG link -> identify DUT (block code, widths,
           signedness) -> single operation (latency) -> optional burst of random vectors (II, throughput) -> verify
The arithmetic of each block (golden result, result packing, random vectors) is in ops.py.
The bench protocol is the one of the source's common/host/bench.py (registers in fpga.py).
"""
from __future__ import annotations

import random
import time

from .. import envcheck
from ..config import MOCK_BOARD, SOURCE_ROOT
from ..data import source as src
from ..jobs import JobContext, JobError, JobKind, manager
from . import fpga as F
from .numbers import OperandError, encode, fits, fmt_bits, min_width, parse_int, value_range
from .ops import op as block_op, special_case

STEPS = ["check board", "program FPGA", "open JTAG link", "identify design", "compute", "measure throughput", "verify"]


# --------------------------------------------------------------------------- planning
def _design(key: str, block: str = "multiplier") -> dict:
    for d in src.designs(block):
        if d["key"] == key:
            if not d.get("project"):
                raise JobError("bad_design", f"'{d['label']}' is software: run it on the Nios V instead")
            return d
    raise JobError("bad_design", f"Unknown design '{key}'")


def _range_text(w: int, signed: bool) -> str:
    lo, hi = value_range(w, signed)
    return f"{lo:,} … {hi:,}" if w <= 32 else (f"−2^{w - 1} … 2^{w - 1}−1" if signed else f"0 … 2^{w}−1")


def runnable_builds(design: str, block: str = "multiplier") -> list[dict]:
    """Board builds of a design that can run a live operation (a .sof exists, not a delay-probe build)."""
    _design(design, block)
    stored = {r["name"]: r for r in src.board_results(block)}
    out = []
    for b in src.builds(block):
        if b["design"] != design or not b["sof_available"] or b["probe"] or not b.get("wa"):
            continue
        r = stored.get(b["name"])
        out.append({
            "name": b["name"], "project": b["project"], "sof": b["sof"], "wa": b["wa"], "wb": b["wb"],
            "a_signed": b["a_signed"], "b_signed": b["b_signed"], "suffix": b["suffix"], "params": b["params"],
            "range_a": _range_text(b["wa"], b["a_signed"]), "range_b": _range_text(b["wb"], b["b_signed"]),
            "stored": None if r is None else {k: r.get(k) for k in (
                "status", "vectors_checked", "errors", "latency_cycles", "latency_ns", "ii_cycles",
                "throughput_mops", "timestamp")},
        })
    return sorted(out, key=lambda x: (x["wa"] + x["wb"], x["suffix"] is not None, x["name"]))


def _sort_key(b: dict, a: int, bv: int) -> tuple:
    sign_penalty = (b["a_signed"] and a >= 0) + (b["b_signed"] and bv >= 0)
    return (b["wa"] + b["wb"], max(b["wa"], b["wb"]), sign_penalty, b["suffix"] is not None, b["name"])


def plan(params: dict) -> dict:
    block = str(params.get("block") or "multiplier")
    o = block_op(block)
    design = str(params.get("design") or "")
    d = _design(design, block)
    na, nb = o.names
    try:
        a = parse_int(params.get("a"), na)
        b = parse_int(params.get("b"), nb)
    except OperandError as e:
        raise JobError(e.code, str(e)) from e
    # the divider has one SIGNED for both operands: a negative operand makes both signed
    neg_a, neg_b = (a < 0 or b < 0, a < 0 or b < 0) if o.shared_sign else (a < 0, b < 0)
    need = {na: (min_width(a, neg_a), neg_a), nb: (min_width(b, neg_b), neg_b)}
    for name, (w, _) in need.items():
        if w > 128:
            raise JobError("too_large", f"{name} needs {w} bits; the largest {block} is 128 bits",
                           "Use operands within ±2^127 (signed) or below 2^128 (unsigned)")
    builds = runnable_builds(design, block)
    if not builds:
        raise JobError("no_build", f"No board bitstream of {d['label']} is available",
                       "Build one in the design project (common/scripts/build_board.py)")
    wanted = params.get("build")
    if wanted:
        builds = [x for x in builds if x["name"] == wanted]
        if not builds:
            raise JobError("no_build", f"Build '{wanted}' is not available for {d['label']}")
    ok = [x for x in builds if fits(a, x["wa"], x["a_signed"]) and fits(b, x["wb"], x["b_signed"])
          and (not o.shared_sign or not (a < 0 or b < 0) or (x["a_signed"] and x["b_signed"]))]
    if not ok:
        biggest = max(builds, key=lambda x: (x["wa"] * x["wb"], x["a_signed"] + x["b_signed"]))
        bits = lambda n: f"{n} bit{'s' if n != 1 else ''}"  # noqa: E731
        sign_note = ""
        if (a < 0 or b < 0) and not any((x["a_signed"] or a >= 0) and (x["b_signed"] or b >= 0) for x in builds):
            sign_note = "No built configuration has the signed operand(s) your input needs. "
        msg = (f"{d['label']}: no built board configuration holds {na} = {a:,} ({bits(need[na][0])}"
               f"{', signed' if need[na][1] else ''}) and {nb} = {b:,} ({bits(need[nb][0])}{', signed' if need[nb][1] else ''})")
        hint = (sign_note + f"Largest build: {biggest['name']} ({na}: {biggest['range_a']}, {nb}: {biggest['range_b']}). "
                "Pick smaller operands or another design.")
        fit_note = _fit_note(design, max(need[na][0], need[nb][0]), block)
        if fit_note:
            hint = fit_note + " " + hint
        raise JobError("no_build", msg, hint, data={"builds": [x["name"] for x in builds]})
    best = min(ok, key=lambda x: _sort_key(x, a, b))
    wa, wb, sa, sb = best["wa"], best["wb"], best["a_signed"], best["b_signed"]
    ea, eb = encode(a, wa), encode(b, wb)
    exp = o.describe(o.golden(ea, eb, wa, wb, sa, sb), wa, wb, sa, sb)
    return {
        "block": block, "symbol": o.symbol,
        "design": design, "label": d["label"], "kind": d["kind"], "color": d.get("color"),
        "a": str(a), "b": str(b), "build": best, "alternatives": [x["name"] for x in ok if x is not best],
        "operands": {"a": {"value": str(a), "signed": sa, **fmt_bits(ea, wa)},
                     "b": {"value": str(b), "signed": sb, **fmt_bits(eb, wb)}},
        "expected": {**exp, **(exp.get("product") or {})},
        "special": special_case(block, a, b, wa, sa),
        "burst": bool(params.get("burst", True)),
        "force_program": bool(params.get("force_program", False)),
        "seed": int(params.get("seed") or time.time_ns() % 2**31),
    }


def _fit_note(design: str, width: int, block: str = "multiplier") -> str:
    """Data-driven note on the needed width: does not fit the device (fit = 0) or was never compiled."""
    try:
        rows = [r for r in src.summary(block) if r["design"] == design]
        widths = src.block_def(block)["widths"]
    except Exception:  # noqa: BLE001
        return ""
    w = min((x for x in widths if x >= width), default=None)
    if w is None:
        return ""
    r = next((r for r in rows if r["width"] == w), None)
    if r is None:
        return f"No {w}×{w} version of this design was compiled in the design project."
    if r.get("fit") == 0:
        return (f"A {w}×{w} {r['label']} does not fit the EP4CE22 "
                f"({r['le']:,} LEs estimated vs {src.registry()['device']['logic_elements']:,}).")
    return ""


# --------------------------------------------------------------------------- running
def _from_words(ws: list[int]) -> int:
    return sum(w << (32 * i) for i, w in enumerate(ws))


def _words(v: int, n: int) -> list[int]:
    return [(v >> (32 * i)) & 0xFFFFFFFF for i in range(n)]


def _dut_info(link: F.JtagLink) -> dict:
    info, clk, caps = link.read_burst(F.A_DUT_INFO, 3)
    info2 = link.read(F.A_DUT_INFO2)
    return {"code": info >> 24, "block": F.DUT_CODES.get(info >> 24, hex(info >> 24)), "variant": (info >> 16) & 0xFF,
            "a_signed": bool(info >> 15 & 1), "wa": info & 0x1FF, "b_signed": bool(info2 >> 15 & 1), "wb": info2 & 0x1FF,
            "param": (info2 >> 16) & 0xFF, "clk_hz": clk, "vec_aw": caps >> 24, "res_words": (caps >> 16) & 0xFF,
            "opw_words": (caps >> 8) & 0xFF, "version": caps & 0xFF}


def _identify(link: F.JtagLink, b: dict, block: str = "multiplier") -> dict:
    if link.bridge_id() != F.BRIDGE_MAGIC:
        raise F.FpgaError("wrong_design", "The FPGA does not contain the VeriLab/bench JTAG bridge")
    if link.read(F.A_ID) != F.BENCH_MAGIC:
        raise F.FpgaError("wrong_design", "bench_core not found behind the JTAG bridge")
    dut = _dut_info(link)
    if dut["version"] < F.MIN_BENCH_VERSION:
        raise F.FpgaError("wrong_design", f"bench version {dut['version']} is too old")
    code = src.block_def(block).get("dut_code")
    if code is not None and dut["code"] != code:
        raise F.FpgaError("wrong_design", f"The FPGA holds a {dut['block']} bench, expected a {block}")
    if (dut["wa"], dut["wb"], dut["a_signed"], dut["b_signed"]) != (b["wa"], b["wb"], b["a_signed"], b["b_signed"]):
        raise F.FpgaError("wrong_design", f"The FPGA holds a {dut['wa']}×{dut['wb']} design, expected {b['name']}")
    link.write(F.A_SCRATCH, 0xA5A55A5A)
    if link.read(F.A_SCRATCH) != 0xA5A55A5A:
        raise F.FpgaError("link_error", "Scratch register read-back failed", "Re-plug the board and retry")
    return dut


def _wait_idle(link: F.JtagLink, ctx: JobContext) -> int:
    for _ in range(2000):
        st = link.read(F.A_STATUS)
        if not st & F.ST_BUSY:
            return st
        ctx.check()
    raise F.FpgaError("dut_timeout", "The design stays busy", "Press Run again with 'reprogram' to reset the FPGA")


def _single(link: F.JtagLink, ctx: JobContext, dut: dict, ea: int, eb: int) -> tuple[int, int, int]:
    link.write(F.A_OP_A, *_words(ea, 4), *_words(eb, 4))
    link.write(F.A_CTRL, F.CTRL_SINGLE)
    st, _, _, lat = link.read_burst(F.A_STATUS, 4)        # STATUS, BURST_N, TIMEOUT, LAT_CYC
    if st & F.ST_BUSY:
        st = _wait_idle(link, ctx)
        lat = link.read(F.A_LAT_CYC)
    res = _from_words(link.read_burst(F.A_RESULT, dut["res_words"]))
    return res, lat, st


def _burst(link: F.JtagLink, ctx: JobContext, dut: dict, pairs: list[tuple[int, int]]) -> tuple[dict, list[int]]:
    n = len(pairs)
    data: list[int] = []
    for ea, eb in pairs:
        data += _words(ea, 4) + _words(eb, 4)
    link.write(F.OPRAM_BASE, *data)
    link.write(F.A_BURST_N, n)
    link.write(F.A_CTRL, F.CTRL_BURST)
    st = _wait_idle(link, ctx)
    burst_cyc, first_lat, stall = link.read_burst(F.A_BURST_CYC, 3)
    rw = dut["res_words"]
    if rw <= 3:
        raw: list[int] = []
        for i in range(n):
            raw += link.read_burst(F.RESRAM_BASE + 8 * i, rw)
            if i % 32 == 31:
                ctx.progress(0.7 + 0.25 * i / n)
        res = [_from_words(raw[i * rw:(i + 1) * rw]) for i in range(n)]
    else:
        raw = link.read_burst(F.RESRAM_BASE, 8 * n)
        res = [_from_words(raw[8 * i:8 * i + rw]) for i in range(n)]
    return {"n": n, "status": st, "burst_cycles": burst_cyc, "first_latency": first_lat, "stall_cycles": stall}, res


def _board_ready(ctx: JobContext) -> None:
    c = envcheck.board_check_now()
    ctx.log(f"board: {c.state} - {c.detail}")
    if c.state == "error":
        code = "no_cable" if "not detected" in c.detail else "board_error"
        raise JobError(code, c.detail, c.hint)
    if c.state == "warn" and (c.data or {}).get("busy") == "other":
        raise JobError("cable_busy", c.detail, c.hint)


def connect(ctx: JobContext, b: dict, force_program: bool, block: str, timing: dict,
            param: int | None = None) -> tuple[F.JtagLink, dict]:
    """program FPGA (skipped if VeriLab already loaded this .sof) -> JTAG link -> identify the DUT.
    A DUT that does not match makes one reprogram attempt. `param` = expected DUT_PARAM (matrix: N)."""
    sof = (SOURCE_ROOT / b["sof"]).resolve()
    st = F.board_state
    dut = None
    for attempt in (1, 2):
        ctx.step("program FPGA", f"{b['name']}.sof")
        if st.loaded(sof) and not force_program and attempt == 1:
            ctx.log(f"{b['name']}.sof is already in the FPGA (programmed by VeriLab), skipping")
            ctx.detail("already loaded")
        elif MOCK_BOARD:
            ctx.log(f"mock board: {b['name']}.sof is not programmed (VERILAB_MOCK_BOARD=1)")
            ctx.detail("mock: nothing programmed")
            st.close_link()
            st.mark_programmed(sof)
            timing["programmed"] = True
            timing["program_s"] = 0.0
        else:
            st.close_link()
            t0 = time.time()
            code, out = ctx.run(F.program_cmd(sof), timeout=120)
            if code != 0:
                st.forget()
                e = F.explain_program_failure(out)
                raise JobError(e.code, e.message, e.hint)
            st.mark_programmed(sof)
            timing["programmed"] = True
            timing["program_s"] = round(time.time() - t0, 2)
        ctx.progress(0.35)

        ctx.step("open JTAG link", "starting the Virtual-JTAG server")
        t0 = time.time()
        try:
            link, reused = st.get_link(poll=ctx.check)
        except F.FpgaError as e:
            # quartus_stp occasionally exits while the JTAG server is still settling right after
            # programming: wait a moment and start it once more before giving up
            ctx.log(f"{e.message}; retrying the JTAG link in 1.5 s")
            ctx.sleep(1.5)
            try:
                link, reused = st.get_link(poll=ctx.check)
            except F.FpgaError as e2:
                st.forget()
                raise JobError(e2.code, e2.message, e2.hint) from e2
        timing["link_reused"] = reused
        timing["link_s"] = round(time.time() - t0, 2)
        ctx.log(f"link {'reused' if reused else 'opened'}: {link.target}")
        ctx.progress(0.5)

        ctx.step("identify design", "reading the DUT description from the FPGA")
        try:
            dut = _identify(link, b, block)
            if param is not None and dut["param"] != param:
                raise F.FpgaError("wrong_design", f"The FPGA holds N = {dut['param']}, expected {param}")
            break
        except F.FpgaError as e:
            st.forget()
            if attempt == 1 and not timing["programmed"]:
                ctx.log(f"{e.message}; reprogramming")
                continue
            raise JobError(e.code, e.message, e.hint or "Retry with 'reprogram'") from e
    assert dut is not None
    return link, dut


def run_board(ctx: JobContext, p: dict) -> dict:
    block = p.get("block") or "multiplier"
    o = block_op(block)
    b = p["build"]
    st = F.board_state
    timing: dict = {"programmed": False, "link_reused": False}

    ctx.step("check board", "looking for the DE0-Nano")
    _board_ready(ctx)
    ctx.progress(0.05)

    link, dut = connect(ctx, b, p["force_program"], block, timing)
    ctx.log(f"DUT: {dut['block']} {dut['wa']}{'s' if dut['a_signed'] else 'u'} x {dut['wb']}"
            f"{'s' if dut['b_signed'] else 'u'} variant 0x{dut['variant']:02x} param {dut['param']} "
            f"clk {dut['clk_hz'] / 1e6:g} MHz")
    wa, wb, sa, sb = b["wa"], b["wb"], b["a_signed"], b["b_signed"]
    period_ns = 1e9 / dut["clk_hz"] if dut["clk_hz"] else None

    try:
        link.write(F.A_CTRL, F.CTRL_CLEAR | F.CTRL_DUT_RESET)
        ctx.step("compute", f"{p['a']} {o.symbol} {p['b']}")
        ea, eb = encode(int(p["a"]), wa), encode(int(p["b"]), wb)
        t0 = time.time()
        res, lat, status = _single(link, ctx, dut, ea, eb)
        timing["compute_s"] = round(time.time() - t0, 3)
        exp = o.golden(ea, eb, wa, wb, sa, sb)
        flags = {"done": bool(status & F.ST_DONE), "timeout": bool(status & F.ST_TIMEOUT),
                 "spurious": bool(status & F.ST_SPURIOUS)}
        ctx.log(f"result = 0x{res:x} (expected 0x{exp:x}), latency {lat} cycles, status 0x{status:x}")
        ctx.progress(0.65)

        burst = None
        if not p["burst"]:
            ctx.skip("measure throughput", "not requested")
        else:
            ctx.step("measure throughput", "back-to-back burst from the on-chip vector RAM")
            rng = random.Random(p["seed"])
            depth = 1 << dut["vec_aw"]
            pairs = [(ea, eb)] + [o.rand_pair(rng, wa, wb, sa, sb) for _ in range(depth - 1)]
            t0 = time.time()
            bst, results = _burst(link, ctx, dut, pairs)
            timing["burst_s"] = round(time.time() - t0, 2)
            errs = [f"[{i}] a=0x{x:x} b=0x{y:x} got 0x{r:x} expected 0x{o.golden(x, y, wa, wb, sa, sb):x}"
                    for i, ((x, y), r) in enumerate(zip(pairs, results)) if r != o.golden(x, y, wa, wb, sa, sb)]
            n = bst["n"]
            ii = (bst["burst_cycles"] - bst["first_latency"] - 1) / (n - 1) if n > 1 else None
            burst = {**bst, "ii_cycles": ii, "checked": n, "errors": len(errs), "error_samples": errs[:5],
                     "throughput_mops": (dut["clk_hz"] / ii / 1e6) if ii else None,
                     "flags": {"timeout": bool(bst["status"] & F.ST_TIMEOUT), "spurious": bool(bst["status"] & F.ST_SPURIOUS)}}
            ctx.log(f"burst: {n} vectors, {bst['burst_cycles']} cycles, first latency {bst['first_latency']}, "
                    f"II {ii}, errors {len(errs)}")
    except F.FpgaError as e:
        st.forget()
        raise JobError(e.code, e.message, e.hint) from e

    ctx.step("verify", "comparing with Python's exact integer " + ("quotient and remainder" if block == "divider" else "product"))
    stored = b.get("stored")
    agrees = None
    if stored and stored.get("latency_cycles") is not None and p["kind"] != "mdiv":   # mdiv latency depends on the data
        agrees = lat == stored["latency_cycles"] and (
            burst is None or burst["ii_cycles"] is None or stored.get("ii_cycles") is None
            or abs(burst["ii_cycles"] - float(stored["ii_cycles"])) < 1e-9)
    match = res == exp
    return {
        "design": p["design"], "label": p["label"], "kind": p["kind"], "color": p["color"],
        "target": "board", "build": {k: b[k] for k in ("name", "project", "wa", "wb", "a_signed", "b_signed", "suffix")},
        "block": block, "symbol": o.symbol, "operands": p["operands"], "special": p.get("special"),
        **o.describe(res, wa, wb, sa, sb),
        "expected": p["expected"],
        "match": match, "status_flags": flags,
        "latency_cycles": lat, "latency_ns": lat * period_ns if period_ns else None,
        "clk_mhz": dut["clk_hz"] / 1e6, "burst": burst,
        "all_correct": match and (burst is None or burst["errors"] == 0) and not flags["timeout"] and not flags["spurious"],
        "dut": dut, "stored": stored, "agrees_with_stored": agrees, "timing": timing,
    }


def _validate(params: dict) -> dict:
    return plan(params)


manager.register(JobKind(
    kind="board.multiply", lane="board", runner=run_board, validate=lambda q: _validate({**q, "block": "multiplier"}),
    timeout_s=240, steps=STEPS,
    title=lambda p: f"{p['label']} · {p['a']} × {p['b']} · board ({p['build']['name']})",
))
manager.register(JobKind(
    kind="board.divide", lane="board", runner=run_board, validate=lambda q: _validate({**q, "block": "divider"}),
    timeout_s=240, steps=STEPS,
    title=lambda p: f"{p['label']} · {p['a']} ÷ {p['b']} · board ({p['build']['name']})",
))

__all__ = ["plan", "runnable_builds", "run_board"]
