"""Live Questa simulation of one product (multiplier) or one quotient + remainder (divider).

The RTL is compiled BY PATH from the source project (the source list of the design's regression
testbench in its sim/sim.json), together with a small VeriLab testbench generated here, into a
work library under runtime/sim/lib/ (cached until a source file changes). Each run is one vsim call
with the widths/signedness as generics and the operands as plusargs; the testbench prints the product
(and, for sequential designs, the latency in clock cycles measured like the source testbench) and
dumps a VCD that is returned as a waveform.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import time
from pathlib import Path

from ..config import RUNTIME_DIR, SOURCE_ROOT, assert_writable
from ..data import source as src
from ..jobs import JobContext, JobError, JobKind, manager
from ..tools import find_tool, license_env
from .numbers import OperandError, encode, fits, fmt_bits, min_width, parse_int, value_range
from .ops import op as block_op, special_case
from .vcd import parse_vcd

STEPS = ["prepare", "compile RTL", "simulate", "read waveform", "verify"]
CLK_NS = 20   # 50 MHz, the board clock
OPTION_KEYS = {"AUTO_SWAP": (0, 1), "ARCH": (0, 1), "FINAL_ADDER": (0, 1)}   # user-selectable, if the design has them
LIB_DIR = RUNTIME_DIR / "sim" / "lib"


# --------------------------------------------------------------------------- planning
def _design(key: str, block: str = "multiplier") -> dict:
    for d in src.designs(block):
        if d["key"] == key:
            if not d.get("sim"):
                raise JobError("bad_design", f"'{d['label']}' has no RTL to simulate (software design)")
            return d
    raise JobError("bad_design", f"Unknown design '{key}'")


def _sources(d: dict) -> list[Path]:
    sj = (SOURCE_ROOT / d["sim"]["sim_json"]).resolve()
    if not sj.exists():
        raise JobError("source_missing", f"{d['sim']['sim_json']} not found in the design project")
    spec = json.loads(sj.read_text(encoding="utf-8"))
    tb = spec["testbenches"].get(d["sim"]["testbench"])
    if tb is None:
        raise JobError("source_missing", f"testbench '{d['sim']['testbench']}' not in {d['sim']['sim_json']}")
    files = [(sj.parent / s).resolve() for s in tb["sources"] if not s.replace("\\", "/").startswith("tb/")]
    missing = [str(f) for f in files if not f.exists()]
    if missing:
        raise JobError("source_missing", f"RTL file missing: {missing[0]}")
    return files


def _width_for(v: int, signed: bool, widths: list[int]) -> int | None:
    need = min_width(v, signed)
    return next((w for w in widths if w >= need), None)


def _clocked(d: dict) -> bool:
    return d["kind"] in ("seq", "pipe", "mdiv") or d["sim"].get("interface") == "handshake"


def expected_cycles(d: dict, gen: dict, wa: int, wb: int, block: str = "multiplier") -> int | None:
    """Latency the source testbenches expect (None: combinational, or data-dependent as the multiplicative dividers)."""
    if not _clocked(d) or d["kind"] == "mdiv":
        return None
    if block == "multiplier":                                      # sequential multipliers: ceil(Wq / k) + 1
        k = gen.get("BITS_PER_CYCLE", 1) if gen.get("VARIANT") == 3 else 1
        wq = wa if gen.get("AUTO_SWAP", 1) and wa < wb else wb
        return -(-wq // k) + 1
    # dividers (tb_seq_div / tb_div_pipe): v1 WN + 1, v2 WN + 2, radix and pipelined ceil(WN / k) + 2
    if d["kind"] == "pipe":
        return -(-wa // gen.get("ROWS_PER_STAGE", 1)) + 2
    v = gen.get("VARIANT")
    if v == 1:
        return wa + 1
    if v == 2:
        return wa + 2
    return -(-wa // gen.get("BITS_PER_CYCLE", 1)) + 2


def plan(params: dict) -> dict:
    block = str(params.get("block") or "multiplier")
    o = block_op(block)
    d = _design(str(params.get("design") or ""), block)
    widths = [w for w in src.block_def(block)["sim_widths"] if w <= d["sim"].get("max_width", 10 ** 6)]
    na, nb = o.names
    try:
        a = parse_int(params.get("a"), na)
        b = parse_int(params.get("b"), nb)
    except OperandError as e:
        raise JobError(e.code, str(e)) from e
    if o.shared_sign:                                              # divider: one SIGNED for both operands
        sg = bool(params["signed"]) if params.get("signed") is not None else (a < 0 or b < 0)
        sa = sb = sg
    else:
        sa = bool(params["a_signed"]) if params.get("a_signed") is not None else a < 0
        sb = bool(params["b_signed"]) if params.get("b_signed") is not None else b < 0
    if (a < 0 and not sa) or (b < 0 and not sb):
        raise JobError("bad_input", "A negative operand needs a signed input", "Enable 'signed' for that operand")
    wa = int(params.get("wa") or params.get("wn") or 0) or _width_for(a, sa, widths)
    wb = int(params.get("wb") or params.get("wd") or 0) or _width_for(b, sb, widths)
    for name, v, w, s in ((na, a, wa, sa), (nb, b, wb, sb)):
        if w is None:
            raise JobError("too_large", f"{name} = {v:,} needs more than {widths[-1]} bits",
                           f"{d['label']} is verified for {', '.join(map(str, widths))}-bit operands")
        if w not in widths:
            raise JobError("bad_input", f"Width {w} of {name} is not one of {widths}")
        if not fits(v, w, s):
            lo, hi = value_range(w, s)
            raise JobError("bad_input", f"{name} = {v:,} does not fit {w} bits {'signed' if s else 'unsigned'} ({lo:,} … {hi:,})",
                           "Pick a wider width or leave the width on 'auto'")
    gen = dict(d["sim"]["params"])
    for k, v in (params.get("options") or {}).items():
        if k not in OPTION_KEYS or k not in gen:
            raise JobError("bad_input", f"Option {k} is not available for {d['label']}")
        if int(v) not in OPTION_KEYS[k]:
            raise JobError("bad_input", f"Option {k} must be one of {OPTION_KEYS[k]}")
        gen[k] = int(v)
    widths_gen = ({"WN": wa, "WD": wb, "SIGNED": int(sa)} if o.shared_sign
                  else {"WA": wa, "WB": wb, "A_SIGNED": int(sa), "B_SIGNED": int(sb)})
    ea, eb = encode(a, wa), encode(b, wb)
    exp = o.describe(o.golden(ea, eb, wa, wb, sa, sb), wa, wb, sa, sb)
    return {
        "block": block, "symbol": o.symbol,
        "design": d["key"], "label": d["label"], "kind": d["kind"], "color": d.get("color"),
        "a": str(a), "b": str(b), "wa": wa, "wb": wb, "a_signed": sa, "b_signed": sb,
        "module": d["sim"]["module"], "generics": {**widths_gen, **gen},
        "operands": {"a": {"value": str(a), "signed": sa, **fmt_bits(ea, wa)},
                     "b": {"value": str(b), "signed": sb, **fmt_bits(eb, wb)}},
        "expected": {**exp, **(exp.get("product") or {})},
        "special": special_case(block, a, b, wa, sa),
        "expected_cycles": expected_cycles(d, gen, wa, wb, block),
        "trace": bool(params.get("trace", True)),
    }


# --------------------------------------------------------------------------- testbench
def testbench(d: dict, block: str = "multiplier") -> str:
    """VeriLab's single-vector testbench for a design (generated, never written into the source).
    Multipliers: generics WA/WB/A_SIGNED/B_SIGNED, output p. Dividers: WN/WD/SIGNED, outputs q and r,
    printed packed as {r, q} (the bench layout)."""
    mod = d["sim"]["module"]
    div = src.block_def(block).get("sim_template") == "div"
    extra = [k for k in d["sim"]["params"]]
    pdecl = "\n".join(f"    parameter int {k} = {v};" for k, v in d["sim"]["params"].items())
    pconn = "".join(f", .{k}({k})" for k in extra)
    if div:
        head = """    parameter int WN = 8;                             // dividend width
    parameter int WD = 8;                             // divisor width
    parameter bit SIGNED = 1'b0;
"""
        wa, wb, pw = "WN", "WD", "WN + WD"
        gconn = f".WN(WN), .WD(WD), .SIGNED(SIGNED){pconn}"
        outs = ".q(p[WN-1:0]), .r(p[PW-1:WN])"                # p = {r, q}
        what = "quotient q and remainder r, printed as {r, q}"
    else:
        head = """    parameter int WA = 8;
    parameter int WB = 8;
    parameter bit A_SIGNED = 1'b0;
    parameter bit B_SIGNED = 1'b0;
"""
        wa, wb, pw = "WA", "WB", "WA + WB"
        gconn = f".WA(WA), .WB(WB), .A_SIGNED(A_SIGNED), .B_SIGNED(B_SIGNED){pconn}"
        outs = ".p(p)"
        what = "product p"
    common = f"""`timescale 1ns/1ps
// VeriLab single-vector testbench for {d['label']} ({mod}), generated by VeriLab.
// Operands come from plusargs +A=<hex> +B=<hex>; the waveform goes to +VCD=<file>. Result: {what}.
module verilab_tb;
{head}{pdecl}
    localparam int PW = {pw};
    logic [127:0] ta, tb;
    string vcd;
"""
    if d["kind"] == "comb":
        return common + f"""
    logic [{wa}-1:0] a = '0;
    logic [{wb}-1:0] b = '0;
    wire  [PW-1:0] p;
    logic done = 1'b0;                                // last VCD event: keeps the final values on screen

    {mod} #({gconn}) dut (.a(a), .b(b), {outs});

    initial begin
        if (!$value$plusargs("A=%h", ta) || !$value$plusargs("B=%h", tb)) begin
            $display("VERILAB_ERROR missing +A / +B");
            $finish;
        end
        if (!$value$plusargs("VCD=%s", vcd)) vcd = "wave.vcd";
        $dumpfile(vcd);
        $dumpvars(1, verilab_tb);
        #{CLK_NS} a = ta[{wa}-1:0]; b = tb[{wb}-1:0];   // operands change at t = {CLK_NS} ns
        #{CLK_NS} done = 1'b1;
        $display("VERILAB_RESULT p=%h cycles=-1", p);
        $display("VERILAB_DONE");
        $finish;
    end
endmodule
"""
    return common + f"""
    logic clk = 0, rst = 1;
    always #{CLK_NS // 2} clk = ~clk;                 // {1000 // CLK_NS} MHz, as on the board
    logic in_valid = 0, out_ready = 1;
    wire  in_ready, out_valid;
    logic [{wa}-1:0] a = '0;
    logic [{wb}-1:0] b = '0;
    wire  [PW-1:0] p;
    logic [PW-1:0] res;
    int cyc = 0, acc_cyc = -1, lat = -1;
    localparam int MAX_CYC = 8 * PW + 64;

    {mod} #({gconn}) dut (
        .clk(clk), .rst(rst), .in_valid(in_valid), .in_ready(in_ready), .a(a), .b(b),
        .out_valid(out_valid), .out_ready(out_ready), {outs});

    // latency = clock edges from the accepting edge (in_valid && in_ready) to the edge
    // that takes the result (out_valid && out_ready), as in the source's testbenches
    // (tb_seq_mult.sv, tb_seq_div.sv, tb_div_pipe.sv, tb_mdiv.sv)
    always @(posedge clk) begin
        cyc <= cyc + 1;
        if (!rst && out_valid && out_ready && acc_cyc >= 0 && lat < 0) begin
            lat = cyc - acc_cyc;
            res = p;
        end
        if (!rst && in_valid && in_ready && acc_cyc < 0) acc_cyc = cyc;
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
        @(negedge clk);
        a = ta[{wa}-1:0]; b = tb[{wb}-1:0]; in_valid = 1;
        do @(posedge clk); while (!in_ready);
        @(negedge clk) in_valid = 0;
        for (int i = 0; i < MAX_CYC && lat < 0; i++) @(posedge clk);
        repeat (2) @(negedge clk);
        if (lat < 0) $display("VERILAB_ERROR no result after %0d cycles", MAX_CYC);
        else $display("VERILAB_RESULT p=%h cycles=%0d", res, lat);
        $display("VERILAB_DONE");
        $finish;
    end
endmodule
"""


# --------------------------------------------------------------------------- running
def _questa_error(out: str, what: str) -> JobError:
    if "Unable to checkout a license" in out or "Invalid license environment" in out:
        hint = "Set SALT_LICENSE_SERVER to your Questa licence file (see the environment panel)"
        if not license_env():
            hint = "No SALT_LICENSE_SERVER / LM_LICENSE_FILE is set: " + hint
        return JobError("questa_license", "Questa could not check out a licence", hint)
    errs = [ln.strip() for ln in out.splitlines() if re.match(r"\s*(#\s*)?\*\* (Error|Fatal)", ln)]
    msg = errs[0] if errs else (out.strip().splitlines() or ["no output"])[-1]
    return JobError(f"{what}_failed", f"Questa {what} failed: {msg[:300]}", "See the job log for the full tool output")


def _library(ctx: JobContext, d: dict, tb_text: str, block: str = "multiplier") -> tuple[Path, bool, float]:
    """(library dir, freshly compiled?, compile seconds). Recompiled when a source or the testbench changes."""
    files = _sources(d)
    h = hashlib.sha1(tb_text.encode())
    for f in files:
        st = f.stat()
        h.update(f"{f}|{st.st_mtime_ns}|{st.st_size}".encode())
    tag = f"{block}-{d['key']}"                          # design keys repeat across blocks (sa, r2)
    lib = assert_writable(LIB_DIR / f"{tag}_{h.hexdigest()[:10]}")
    if (lib / "COMPILED").exists():
        ctx.log(f"using the compiled library {lib.name} (sources unchanged)")
        return lib, False, 0.0
    for old in LIB_DIR.glob(f"{tag}_*"):                # older builds of this design
        shutil.rmtree(old, ignore_errors=True)
    lib.mkdir(parents=True, exist_ok=True)
    (lib / "verilab_tb.sv").write_text(tb_text, encoding="utf-8")
    vlib, vlog = find_tool("vlib", "questa"), find_tool("vlog", "questa")
    if not (vlib and vlog):
        raise JobError("tool_missing", "Questa (vlib/vlog) not found", "Install Questa Altera Starter with Quartus")
    t0 = time.time()
    code, out = ctx.run([vlib, "work"], cwd=lib, timeout=60)
    if code != 0:
        raise _questa_error(out, "compile")
    code, out = ctx.run([vlog, "-sv", "-quiet", "-timescale", "1ns/1ps", *map(str, files), "verilab_tb.sv"],
                        cwd=lib, timeout=300)
    if code != 0 or re.search(r"\*\* Error", out):
        shutil.rmtree(lib, ignore_errors=True)
        raise _questa_error(out, "compile")
    (lib / "COMPILED").write_text(json.dumps({"files": [str(f) for f in files]}, indent=1))
    return lib, True, round(time.time() - t0, 2)


def run_sim(ctx: JobContext, p: dict) -> dict:
    block = p.get("block") or "multiplier"
    o = block_op(block)
    d = _design(p["design"], block)
    ctx.step("prepare", f"{p['module']} · {p['wa']}×{p['wb']}")
    tb_text = testbench(d, block)
    vsim = find_tool("vsim", "questa")
    if not vsim:
        raise JobError("tool_missing", "Questa (vsim) not found", "Install Questa Altera Starter with Quartus")
    ctx.progress(0.05)

    ctx.step("compile RTL", "vlog: design project RTL + VeriLab testbench")
    lib, compiled, compile_s = _library(ctx, d, tb_text, block)
    if not compiled:
        ctx.detail("cached (sources unchanged)")
    ctx.progress(0.3)

    ctx.step("simulate", "vsim")
    run_dir = ctx.workdir
    run_dir.mkdir(parents=True, exist_ok=True)
    vcd = run_dir / "wave.vcd"
    wa, wb = p["wa"], p["wb"]
    ea, eb = encode(int(p["a"]), wa), encode(int(p["b"]), wb)
    gens = [f"-g/verilab_tb/{k}={v}" for k, v in p["generics"].items()]
    # visibility for the waveform: the whole design for sequential designs (a few registers), only the
    # testbench for combinational ones (a 64-bit tree has thousands of internal nets)
    acc = "-voptargs=+acc" if _clocked(d) else "-voptargs=+acc+verilab_tb"
    cmd = [vsim, "-c", "-quiet", acc, *gens, "work.verilab_tb",
           f"+A={ea:x}", f"+B={eb:x}", f"+VCD={vcd.as_posix()}", "-do", "run -all; quit -f"]
    t0 = time.time()
    code, out = ctx.run(cmd, cwd=lib, timeout=240)
    sim_s = round(time.time() - t0, 2)
    m = re.search(r"VERILAB_RESULT p=([0-9a-fA-FxXzZ]+) cycles=(-?\d+)", out)
    if not m:
        e = re.search(r"VERILAB_ERROR (.*)", out)
        if e:
            raise JobError("sim_no_result", f"Testbench: {e[1].strip()}", "The design did not produce a result")
        raise _questa_error(out, "simulation")
    raw, cycles = m[1].lower(), int(m[2])
    if any(c in raw for c in "xz"):
        raise JobError("sim_unknown", f"The simulated result contains unknown bits (0x{raw})",
                       "An X/Z reached the output: check the RTL for an uninitialised path")
    ctx.progress(0.8)

    trace = None
    if p.get("trace") and vcd.exists():
        ctx.step("read waveform", "VCD → waveform")
        try:
            trace = parse_vcd(vcd, exclude={"ta", "tb", "res", "vcd", "done"})
        except Exception as e:  # noqa: BLE001 - the waveform is a bonus, the result stands
            ctx.log(f"could not read the waveform: {e}")
    else:
        ctx.skip("read waveform", "not requested" if not p.get("trace") else "no VCD written")

    ctx.step("verify", "comparing with Python's exact integer " + ("quotient and remainder" if block == "divider" else "product"))
    sa, sb = p["a_signed"], p["b_signed"]
    res = int(raw, 16)
    exp = o.golden(encode(int(p["a"]), wa), encode(int(p["b"]), wb), wa, wb, sa, sb)
    seq = _clocked(d)
    return {
        "block": block, "symbol": o.symbol,
        "design": p["design"], "label": p["label"], "kind": p["kind"], "color": p["color"], "target": "sim",
        "module": p["module"], "generics": p["generics"],
        "operands": p["operands"], "special": p.get("special"),
        **o.describe(res, wa, wb, sa, sb),
        "expected": p["expected"],
        "match": res == exp, "all_correct": res == exp,
        "latency_cycles": cycles if seq else None,
        "expected_cycles": p["expected_cycles"],
        "cycles_ok": (cycles == p["expected_cycles"]) if seq and p["expected_cycles"] is not None else None,
        "clk_mhz": 1000 / CLK_NS if seq else None,
        "latency_ns": cycles * CLK_NS if seq else None,
        "combinational": not seq,
        "trace": trace,
        "testbench": tb_text,
        "sources": [str(f.relative_to(SOURCE_ROOT)).replace("\\", "/") for f in _sources(d)],
        "timing": {"compiled": compiled, "compile_s": compile_s, "sim_s": sim_s},
    }


manager.register(JobKind(
    kind="sim.multiply", lane="sim", runner=run_sim, validate=lambda q: plan({**q, "block": "multiplier"}),
    timeout_s=420, steps=STEPS,
    title=lambda p: f"{p['label']} · {p['a']} × {p['b']} · Questa ({p['wa']}×{p['wb']})",
))
manager.register(JobKind(
    kind="sim.divide", lane="sim", runner=run_sim, validate=lambda q: plan({**q, "block": "divider"}),
    timeout_s=600, steps=STEPS,
    title=lambda p: f"{p['label']} · {p['a']} ÷ {p['b']} · Questa ({p['wa']} / {p['wb']})",
))
