"""Live matrix multiplication C = A x B (N x N, element width W, signed or unsigned) on the board and in Questa.

Interface of both hardware designs (matrix_multiplier/README.md, common/host/bench_matmul.py):
  one transfer in  = one k-slice: in_a = column k of A (element i at bits i*W), in_b = row k of B (element j at j*W)
  one transfer out = one row of C (element j at bits j*CW), CW = 2W + clog2(N), exact
  one matrix       = N transfers in, N transfers out
Board (bench unchanged): the N slices of a matrix go through the operand RAM as one burst of N vectors;
latency L = BURST_CYC - 1 (first slice offered -> last row valid); a burst of floor(depth / N) matrices
back to back gives the matrix interval II = (BURST_CYC - (L + 1)) / (M - 1), as bench_matmul.py.
Questa: a VeriLab testbench streams the N slices, takes the N rows and counts L like the source
testbenches (cycle of the last row taken - cycle of the first slice accepted).
"""
from __future__ import annotations

import random
import re
import time

from ..config import SOURCE_ROOT
from ..data import source as src
from ..jobs import JobContext, JobError, JobKind, manager
from ..tools import find_tool
from . import fpga as F
from .numbers import OperandError, decode, encode, fits, parse_int, value_range
from .vcd import parse_vcd

BLOCK = "matrix"
BOARD_STEPS = ["check board", "program FPGA", "open JTAG link", "identify design", "compute", "measure throughput", "verify"]
SIM_STEPS = ["prepare", "compile RTL", "simulate", "read waveform", "verify"]


def clog2(n: int) -> int:
    return (n - 1).bit_length()


# --------------------------------------------------------------------------- input
def parse(params: dict) -> dict:
    """N, the two matrices (decimal strings), signedness (auto: any negative element) and the element width
    (auto: the smallest of the block's widths that holds every element). Cell errors -> bad_matrix with data.cells."""
    b = src.block_def(BLOCK)
    sizes, widths = b["sizes"], b["element_widths"]
    try:
        n = int(params.get("n") or params.get("size") or 0)
    except (TypeError, ValueError):
        n = 0
    if n not in sizes:
        raise JobError("bad_matrix", f"Matrix size {n}×{n} is not available", f"Choose {', '.join(f'{s}×{s}' for s in sizes)}")
    cells: list[dict] = []
    mats: dict[str, list[list[int]]] = {}
    for name in ("A", "B"):
        rows = params.get(name.lower()) if params.get(name.lower()) is not None else params.get(name)
        if not isinstance(rows, list) or len(rows) != n or any(not isinstance(r, list) or len(r) != n for r in rows):
            raise JobError("bad_matrix", f"Matrix {name} must have {n} rows of {n} values")
        m: list[list[int]] = []
        for i, row in enumerate(rows):
            vals = []
            for j, text in enumerate(row):
                try:
                    vals.append(parse_int(text, f"{name}[{i + 1},{j + 1}]"))
                except OperandError as e:
                    cells.append({"matrix": name, "row": i, "col": j, "message": str(e)})
                    vals.append(0)
            m.append(vals)
        mats[name] = m
    if cells:
        raise JobError("bad_matrix", f"{len(cells)} cell(s) are not whole numbers", "Every element must be a decimal integer",
                       data={"cells": cells})
    flat = [v for m in mats.values() for r in m for v in r]
    signed = bool(params["signed"]) if params.get("signed") is not None else any(v < 0 for v in flat)
    if not signed and any(v < 0 for v in flat):
        raise JobError("bad_matrix", "A negative element needs signed elements", "Enable 'signed'")
    want = params.get("width") or params.get("w")
    cand = [int(want)] if want else widths
    if want and int(want) not in widths:
        raise JobError("bad_matrix", f"Element width {want} is not available", f"Choose {' or '.join(map(str, widths))} bits")
    w = next((x for x in cand if all(fits(v, x, signed) for v in flat)), None)
    if w is None:
        wmax = cand[-1]
        lo, hi = value_range(wmax, signed)
        bad = [{"matrix": nm, "row": i, "col": j, "message": f"{v:,} is outside {lo:,} … {hi:,}"}
               for nm, m in mats.items() for i, r in enumerate(m) for j, v in enumerate(r) if not fits(v, wmax, signed)]
        raise JobError("bad_matrix", f"{len(bad)} element(s) do not fit {wmax}-bit {'signed' if signed else 'unsigned'} elements",
                       f"Elements must lie in {lo:,} … {hi:,}", data={"cells": bad})
    return {"n": n, "w": w, "signed": signed, "a": mats["A"], "b": mats["B"]}


def product(a: list[list[int]], b: list[list[int]]) -> list[list[int]]:
    n = len(a)
    return [[sum(a[i][k] * b[k][j] for k in range(n)) for j in range(n)] for i in range(n)]


def slices(a: list[list[int]], b: list[list[int]], w: int) -> list[tuple[int, int]]:
    """k-slices as bit patterns: column k of A (element i at i*W), row k of B (element j at j*W)."""
    n = len(a)
    return [(sum(encode(a[i][k], w) << (i * w) for i in range(n)), sum(encode(b[k][j], w) << (j * w) for j in range(n)))
            for k in range(n)]


def golden_rows(c: list[list[int]], cw: int) -> list[int]:
    return [sum(encode(v, cw) << (j * cw) for j, v in enumerate(row)) for row in c]


def unpack_rows(rows: list[int], n: int, cw: int, signed: bool) -> list[list[int]]:
    return [[decode((r >> (j * cw)) & ((1 << cw) - 1), cw, signed) for j in range(n)] for r in rows]


def _mat_str(m: list[list[int]]) -> list[list[str]]:
    return [[str(v) for v in r] for r in m]


def _common(d: dict, p: dict) -> dict:
    c = product(p["a"], p["b"])
    cw = 2 * p["w"] + clog2(p["n"])
    return {"block": BLOCK, "symbol": "×", "design": d["key"], "label": d["label"], "kind": d["kind"], "color": d.get("color"),
            "n": p["n"], "w": p["w"], "signed": p["signed"], "cw": cw, "a": _mat_str(p["a"]), "b": _mat_str(p["b"]),
            "expected": {"c": _mat_str(c)}, "macs": p["n"] ** 3}


def _design(key: str) -> dict:
    d = next((x for x in src.designs(BLOCK) if x["key"] == key), None)
    if d is None:
        raise JobError("bad_design", f"Unknown design '{key}'")
    if d["kind"] == "sw":
        raise JobError("bad_design", f"'{d['label']}' is software: run it on the Nios V instead")
    return d


# --------------------------------------------------------------------------- board
def runnable_builds(design: str) -> list[dict]:
    _design(design)
    stored = {r["name"]: r for r in src.board_results(BLOCK)}
    out = []
    for b in src.builds(BLOCK):
        if b["design"] != design or not b["sof_available"] or b.get("n") is None:
            continue
        r = stored.get(b["name"])
        out.append({"name": b["name"], "project": b["project"], "sof": b["sof"], "n": b["n"], "wa": b["wa"], "wb": b["wb"],
                    "a_signed": b["a_signed"], "b_signed": b["b_signed"], "suffix": b["suffix"], "params": b["params"],
                    "stored": None if r is None else {k: r.get(k) for k in (
                        "status", "vectors_checked", "errors", "latency_cycles", "latency_ns", "ii_cycles", "throughput_mops", "timestamp")}})
    return sorted(out, key=lambda x: (x["n"], x["wa"], x["a_signed"], x["name"]))


def board_plan(params: dict) -> dict:
    d = _design(str(params.get("design") or ""))
    p = parse(params)
    builds = [b for b in runnable_builds(d["key"]) if b["n"] == p["n"]]
    if not builds:
        raise JobError("no_build", f"No board bitstream of {d['label']} for {p['n']}×{p['n']} matrices",
                       _fit_note(d["key"], p["n"]) or "Build one in the design project (common/scripts/build_board.py)")
    flat = [v for m in (p["a"], p["b"]) for r in m for v in r]
    ok = [b for b in builds if (b["a_signed"] or not p["signed"]) and b["wa"] >= p["w"] and all(fits(v, b["wa"], b["a_signed"]) for v in flat)]
    if not ok:
        have = ", ".join(sorted({f"{b['wa']}-bit {'signed' if b['a_signed'] else 'unsigned'}" for b in builds}))
        raise JobError("no_build", f"{d['label']}: no {p['n']}×{p['n']} build holds these {'signed ' if p['signed'] else ''}elements",
                       (_fit_note(d["key"], p["n"], 16) + " " if p["w"] == 16 else "") + f"Built element types at this size: {have}")
    best = min(ok, key=lambda b: (b["wa"], b["a_signed"] != p["signed"], b["name"]))
    p.update(w=best["wa"], signed=best["a_signed"])
    return {**_common(d, p), "build": best, "burst": bool(params.get("burst", True)),
            "force_program": bool(params.get("force_program", False)), "seed": int(params.get("seed") or time.time_ns() % 2**31)}


def _fit_note(design: str, n: int, w: int | None = None) -> str:
    rows = [r for r in src.summary(BLOCK) if r["design"] == design and r["n"] == n and (w is None or r["width"] == w)]
    nf = next((r for r in rows if r.get("fit") == 0), None)
    if nf:
        return (f"A {n}×{n}×{nf['width']} {nf['label']} does not fit the EP4CE22 "
                f"({nf['le']:,} LEs estimated vs {src.registry()['device']['logic_elements']:,}).")
    return ""


def _rand_matrix(rng: random.Random, n: int, w: int, signed: bool) -> list[list[int]]:
    """The bench's element distribution (bench_matmul.py rand_elem): uniform W bits or, p = 1/2, a random bit length
    (and, signed, p = 1/2 negated)."""
    def elem() -> int:
        x = rng.getrandbits(w)
        if rng.getrandbits(1):
            x >>= rng.randrange(w)
        if signed and rng.getrandbits(1):
            x = -x
        return decode(x & ((1 << w) - 1), w, signed)
    return [[elem() for _ in range(n)] for _ in range(n)]


def _burst(link: F.JtagLink, ctx: JobContext, dut: dict, vec: list[tuple[int, int]]) -> tuple[dict, list[int]]:
    from .board import _from_words, _wait_idle, _words
    data: list[int] = []
    for va, vb in vec:
        data += _words(va, 4) + _words(vb, 4)
    link.write(F.OPRAM_BASE, *data)
    link.write(F.A_BURST_N, len(vec))
    link.write(F.A_CTRL, F.CTRL_BURST)
    st = _wait_idle(link, ctx)
    burst_cyc, first_lat, stall = link.read_burst(F.A_BURST_CYC, 3)
    n, rw = len(vec), dut["res_words"]
    if rw <= 3:
        raw: list[int] = []
        for i in range(n):
            raw += link.read_burst(F.RESRAM_BASE + 8 * i, rw)
        rows = [_from_words(raw[i * rw:(i + 1) * rw]) for i in range(n)]
    else:
        raw = link.read_burst(F.RESRAM_BASE, 8 * n)
        rows = [_from_words(raw[8 * i:8 * i + rw]) for i in range(n)]
    return {"status": st, "burst_cycles": burst_cyc, "first_latency": first_lat, "stall_cycles": stall}, rows


def run_board(ctx: JobContext, p: dict) -> dict:
    from .board import _board_ready, connect
    b = p["build"]
    n, w, sg, cw = p["n"], b["wa"], b["a_signed"], p["cw"]
    timing: dict = {"programmed": False, "link_reused": False}
    ctx.step("check board", "looking for the DE0-Nano")
    _board_ready(ctx)
    ctx.progress(0.05)
    link, dut = connect(ctx, b, p["force_program"], BLOCK, timing, param=n)
    ctx.log(f"DUT: {dut['block']} N={dut['param']} W={dut['wa']} {'signed' if dut['a_signed'] else 'unsigned'} "
            f"variant 0x{dut['variant']:02x} clk {dut['clk_hz'] / 1e6:g} MHz")
    a = [[int(v) for v in r] for r in p["a"]]
    bm = [[int(v) for v in r] for r in p["b"]]
    exp_rows = golden_rows(product(a, bm), cw)
    period_ns = 1e9 / dut["clk_hz"] if dut["clk_hz"] else None
    try:
        link.write(F.A_CTRL, F.CTRL_CLEAR | F.CTRL_DUT_RESET)
        ctx.step("compute", f"{n}×{n} matrices: {n} k-slices in, {n} rows of C out")
        t0 = time.time()
        st1, rows = _burst(link, ctx, dut, slices(a, bm, w))
        timing["compute_s"] = round(time.time() - t0, 3)
        lat = st1["burst_cycles"] - 1
        flags = {"done": bool(st1["status"] & F.ST_DONE), "timeout": bool(st1["status"] & F.ST_TIMEOUT),
                 "spurious": bool(st1["status"] & F.ST_SPURIOUS)}
        ctx.log(f"latency {lat} cycles (BURST_CYC {st1['burst_cycles']}), status 0x{st1['status']:x}")
        ctx.progress(0.65)
        burst = None
        if not p["burst"]:
            ctx.skip("measure throughput", "not requested")
        else:
            m_count = (1 << dut["vec_aw"]) // n
            ctx.step("measure throughput", f"{m_count} matrices back to back from the on-chip vector RAM")
            rng = random.Random(p["seed"])
            mats = [(a, bm)] + [(_rand_matrix(rng, n, w, sg), _rand_matrix(rng, n, w, sg)) for _ in range(m_count - 1)]
            vec = [v for x, y in mats for v in slices(x, y, w)]
            t0 = time.time()
            bst, got = _burst(link, ctx, dut, vec)
            timing["burst_s"] = round(time.time() - t0, 2)
            exp = [r for x, y in mats for r in golden_rows(product(x, y), cw)]
            errs = [f"matrix {i // n} row {i % n}: got {g:x} expected {e:x}" for i, (g, e) in enumerate(zip(got, exp)) if g != e]
            ii = (bst["burst_cycles"] - (lat + 1)) / (m_count - 1) if m_count > 1 else None
            burst = {**bst, "matrices": m_count, "rows": len(exp), "ii_cycles": ii, "errors": len(errs), "error_samples": errs[:5],
                     "throughput_mmat": (dut["clk_hz"] / ii / 1e6) if ii else None,
                     "gmac_per_s": (dut["clk_hz"] / ii * n ** 3 / 1e9) if ii else None,
                     "flags": {"timeout": bool(bst["status"] & F.ST_TIMEOUT), "spurious": bool(bst["status"] & F.ST_SPURIOUS)}}
            ctx.log(f"burst: {m_count} matrices, {bst['burst_cycles']} cycles, II {ii}, stalls {bst['stall_cycles']}, errors {len(errs)}")
    except F.FpgaError as e:
        F.board_state.forget()
        raise JobError(e.code, e.message, e.hint) from e
    ctx.step("verify", "comparing every element with Python's exact integers")
    stored = b.get("stored")
    agrees = None
    if stored and stored.get("latency_cycles") is not None:
        agrees = lat == stored["latency_cycles"] and (burst is None or burst["ii_cycles"] is None or stored.get("ii_cycles") is None
                                                      or abs(burst["ii_cycles"] - float(stored["ii_cycles"])) < 1e-9)
    c = unpack_rows(rows, n, cw, sg)
    match = rows == exp_rows
    return {**{k: p[k] for k in ("block", "symbol", "design", "label", "kind", "color", "n", "cw", "a", "b", "expected", "macs")},
            "w": w, "signed": sg, "target": "board",
            "build": {k: b[k] for k in ("name", "project", "n", "wa", "a_signed", "suffix")},
            "c": _mat_str(c), "match": match, "wrong": [[i, j] for i in range(n) for j in range(n) if str(c[i][j]) != p["expected"]["c"][i][j]],
            "status_flags": flags, "latency_cycles": lat, "latency_ns": lat * period_ns if period_ns else None,
            "clk_mhz": dut["clk_hz"] / 1e6, "burst": burst,
            "all_correct": match and (burst is None or burst["errors"] == 0) and not flags["timeout"] and not flags["spurious"],
            "dut": dut, "stored": stored, "agrees_with_stored": agrees, "timing": timing}


# --------------------------------------------------------------------------- Questa
def sim_plan(params: dict) -> dict:
    d = _design(str(params.get("design") or ""))
    if not d.get("sim"):
        raise JobError("bad_design", f"'{d['label']}' has no RTL to simulate")
    p = parse(params)
    gen = {"N": p["n"], "W": p["w"], "SIGNED": int(p["signed"]), **d["sim"]["params"]}
    return {**_common(d, p), "module": d["sim"]["module"], "generics": gen,
            "expected_cycles": expected_latency(d, p["n"], p["w"]), "trace": bool(params.get("trace", True))}


def expected_latency(d: dict, n: int, w: int) -> int | None:
    """Latency the stored data gives for this design at N x N x W (board.json EXPECT_L, else the summary row,
    whose pipeline-variant latencies are simulated); the systolic array's formula 3N + 2 otherwise."""
    for b in src.builds(BLOCK):
        if b["design"] == d["key"] and b.get("n") == n and b["wa"] == w and b["params"].get("EXPECT_L") is not None:
            return int(b["params"]["EXPECT_L"])
    row = next((r for r in src.summary(BLOCK) if r["design"] == d["key"] and r["n"] == n and r["width"] == w
                and r.get("board_latency_cycles")), None)
    if row:
        return int(row["board_latency_cycles"])
    return 3 * n + 2 if d["key"] == "sa" else None


def testbench(d: dict) -> str:
    """VeriLab's single-matrix testbench (generated; the design project's testbenches are not used)."""
    mod = d["sim"]["module"]
    extra = d["sim"]["params"]
    pdecl = "".join(f"    parameter int {k} = {v};\n" for k, v in extra.items())
    pconn = "".join(f", .{k}({k})" for k in extra)
    return f"""`timescale 1ns/1ps
// VeriLab single-matrix testbench for {d['label']} ({mod}), generated by VeriLab.
// +A=<hex> / +B=<hex>: the N k-slices concatenated, slice k at bits [k*N*W +: N*W] (column k of A / row k of B);
// the N rows of C are printed; latency = cycle of the last row taken - cycle of the first slice accepted.
module verilab_tb;
    parameter int N = 3;
    parameter int W = 8;
    parameter bit SIGNED = 1'b0;
{pdecl}    localparam int CW = 2*W + $clog2(N);
    logic [N*N*W-1:0] ta, tb;
    string vcd;
    logic clk = 0, rst = 1;
    always #10 clk = ~clk;                           // 50 MHz, as on the board
    logic in_valid = 0, out_ready = 1;
    wire  in_ready, out_valid;
    logic [N*W-1:0] in_a = '0, in_b = '0;
    wire  [N*CW-1:0] out_c;
    int cyc = 0, t_first = -1, t_last = -1, rows = 0;
    localparam int MAX_CYC = 4 * N * N + 16 * N + 200;

    {mod} #(.N(N), .W(W), .SIGNED(SIGNED){pconn}) dut (
        .clk(clk), .rst(rst), .in_valid(in_valid), .in_ready(in_ready), .in_a(in_a), .in_b(in_b),
        .out_valid(out_valid), .out_ready(out_ready), .out_c(out_c));

    always @(posedge clk) begin
        cyc <= cyc + 1;
        if (!rst && out_valid && out_ready && rows < N) begin
            $display("VERILAB_ROW %0d %h", rows, out_c);
            rows = rows + 1;
            if (rows == N) t_last = cyc;
        end
    end

    initial begin
        if (!$value$plusargs("A=%h", ta) || !$value$plusargs("B=%h", tb)) begin
            $display("VERILAB_ERROR missing +A / +B");
            $finish;
        end
        if (!$value$plusargs("VCD=%s", vcd)) vcd = "wave.vcd";
        $dumpfile(vcd);
        $dumpvars(0, verilab_tb);
        repeat (2) @(negedge clk);
        rst = 0;
        for (int k = 0; k < N; k++) begin
            @(negedge clk);
            in_a = ta[k*N*W +: N*W]; in_b = tb[k*N*W +: N*W]; in_valid = 1;
            @(posedge clk);
            while (!in_ready) @(posedge clk);
            if (k == 0) t_first = cyc;
        end
        @(negedge clk) in_valid = 0;
        for (int i = 0; i < MAX_CYC && rows < N; i++) @(posedge clk);
        repeat (2) @(negedge clk);
        if (rows < N) $display("VERILAB_ERROR only %0d of %0d rows after %0d cycles", rows, N, MAX_CYC);
        else $display("VERILAB_RESULT cycles=%0d", t_last - t_first);
        $display("VERILAB_DONE");
        $finish;
    end
endmodule
"""


def run_sim(ctx: JobContext, p: dict) -> dict:
    from .sim import CLK_NS, _library, _questa_error, _sources
    d = _design(p["design"])
    n, w, sg, cw = p["n"], p["w"], p["signed"], p["cw"]
    ctx.step("prepare", f"{p['module']} · {n}×{n} · {w}-bit {'signed' if sg else 'unsigned'}")
    tb_text = testbench(d)
    vsim = find_tool("vsim", "questa")
    if not vsim:
        raise JobError("tool_missing", "Questa (vsim) not found", "Install Questa Altera Starter with Quartus")
    ctx.progress(0.05)
    ctx.step("compile RTL", "vlog: design project RTL + VeriLab testbench")
    lib, compiled, compile_s = _library(ctx, d, tb_text, BLOCK)
    if not compiled:
        ctx.detail("cached (sources unchanged)")
    ctx.progress(0.3)
    ctx.step("simulate", "vsim")
    run_dir = ctx.workdir
    run_dir.mkdir(parents=True, exist_ok=True)
    vcd = run_dir / "wave.vcd"
    a = [[int(v) for v in r] for r in p["a"]]
    bm = [[int(v) for v in r] for r in p["b"]]
    sl = slices(a, bm, w)
    ta = sum(x << (k * n * w) for k, (x, _) in enumerate(sl))
    tb = sum(y << (k * n * w) for k, (_, y) in enumerate(sl))
    gens = [f"-g/verilab_tb/{k}={v}" for k, v in p["generics"].items()]
    cmd = [vsim, "-c", "-quiet", "-voptargs=+acc", *gens, "work.verilab_tb",
           f"+A={ta:x}", f"+B={tb:x}", f"+VCD={vcd.as_posix()}", "-do", "run -all; quit -f"]
    t0 = time.time()
    code, out = ctx.run(cmd, cwd=lib, timeout=300)
    sim_s = round(time.time() - t0, 2)
    m = re.search(r"VERILAB_RESULT cycles=(-?\d+)", out)
    if not m:
        e = re.search(r"VERILAB_ERROR (.*)", out)
        if e:
            raise JobError("sim_no_result", f"Testbench: {e[1].strip()}", "The design did not produce all rows of C")
        raise _questa_error(out, "simulation")
    raw_rows = dict((int(i), h.lower()) for i, h in re.findall(r"VERILAB_ROW (\d+) ([0-9a-fA-FxXzZ]+)", out))
    if any(c in h for h in raw_rows.values() for c in "xz"):
        raise JobError("sim_unknown", "A row of C contains unknown bits", "An X/Z reached the output: check the RTL")
    rows = [int(raw_rows[i], 16) for i in range(n)]
    cycles = int(m[1])
    ctx.progress(0.8)
    trace = None
    if p.get("trace") and vcd.exists():
        ctx.step("read waveform", "VCD → waveform")
        try:
            trace = parse_vcd(vcd, exclude={"ta", "tb", "vcd", "rows", "t_first", "t_last"})
        except Exception as e:  # noqa: BLE001
            ctx.log(f"could not read the waveform: {e}")
    else:
        ctx.skip("read waveform", "not requested" if not p.get("trace") else "no VCD written")
    ctx.step("verify", "comparing every element with Python's exact integers")
    c = unpack_rows(rows, n, cw, sg)
    exp_rows = golden_rows(product(a, bm), cw)
    match = rows == exp_rows
    return {**{k: p[k] for k in ("block", "symbol", "design", "label", "kind", "color", "n", "w", "signed", "cw", "a", "b",
                                 "expected", "macs", "module", "generics", "expected_cycles")},
            "target": "sim", "c": _mat_str(c), "match": match, "all_correct": match,
            "wrong": [[i, j] for i in range(n) for j in range(n) if str(c[i][j]) != p["expected"]["c"][i][j]],
            "latency_cycles": cycles, "cycles_ok": cycles == p["expected_cycles"] if p["expected_cycles"] is not None else None,
            "clk_mhz": 1000 / CLK_NS, "latency_ns": cycles * CLK_NS, "combinational": False, "trace": trace, "testbench": tb_text,
            "sources": [str(f.relative_to(SOURCE_ROOT)).replace("\\", "/") for f in _sources(d)],
            "timing": {"compiled": compiled, "compile_s": compile_s, "sim_s": sim_s}}


manager.register(JobKind(
    kind="board.matmul", lane="board", runner=run_board, validate=board_plan, timeout_s=240, steps=BOARD_STEPS,
    title=lambda p: f"{p['label']} · {p['n']}×{p['n']} × {p['n']}×{p['n']} ({p['w']}-bit) · board ({p['build']['name']})",
))
manager.register(JobKind(
    kind="sim.matmul", lane="sim", runner=run_sim, validate=sim_plan, timeout_s=420, steps=SIM_STEPS,
    title=lambda p: f"{p['label']} · {p['n']}×{p['n']} matrices ({p['w']}-bit) · Questa",
))

__all__ = ["parse", "board_plan", "sim_plan", "runnable_builds", "run_board", "run_sim", "testbench"]
