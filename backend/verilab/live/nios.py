"""Live software multiplication / division on the design project's Nios V/m system.

Program: backend/verilab/nios/verilab_main.c (VeriLab) + the design project's unchanged routines
(multiplier: nios-v_software_baseline/sw/src/mul_sw.c; divider: sw/src_div/div_sw.c, built with
-DVL_BENCH_DIV), built into runtime/nios/<bench>/ with the design project's BSP settings for that
benchmark (read from its build_sw.py: the division program has its own BSP with the lightweight
device-driver API) and checked: no multiply/divide instruction, and every routine (and libgcc helper)
instruction-for-instruction identical to the design project's own build (sw/build[_div]/app.dis).
Which files belong to a block: registry blocks[].software_results.

Run: program niosv_baseline.sof (skipped if loaded) -> ash-riscv-gdb-server -> riscv32-unknown-elf-gdb
-batch: load the ELF, stop at main() (after .bss is cleared), write the request into the RAM mailbox
'verilab_mbox', break at verilab_done(), read the mailbox back. No JTAG UART (see verilab_main.c).
Net cycles = raw - median_low(calibration), as in the design project's run_sw.py.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
import statistics
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

from .. import envcheck, hw
from ..config import MOCK_BOARD, EXPECTED_JTAG_ID, RUNTIME_DIR, SOURCE_ROOT, assert_writable
from ..data import source as src
from ..jobs import JobContext, JobError, JobKind, manager
from ..tools import NO_WINDOW, find_tool, tool_env
from . import fpga as F
from .numbers import OperandError, encode, fmt_bits, min_width, parse_int
from .ops import op as block_op, special_case

STEPS = ["check board", "build program", "program FPGA", "start debugger", "load & run", "verify"]
NIOS_SRC = Path(__file__).resolve().parents[1] / "nios"
MAIN_C = NIOS_SRC / "verilab_main.c"          # multiplier / divider (-DVL_BENCH_DIV)
MAT_C = NIOS_SRC / "verilab_mat.c"            # matrix multiplication
NIOS_DIR = RUNTIME_DIR / "nios"
CLK_HZ = 50_000_000
WIDTHS = [8, 16, 32, 64, 128]


MAT_SIZES, MAT_WIDTHS = (3, 5, 7), (8, 16)
# index order = opt[] then naive[] in verilab_mat.c
MAT_ROUTINES = [f"mm_{s}{w}_{n}" for n in MAT_SIZES for w in MAT_WIDTHS for s in "us"] + [f"mmn_{s}{w}" for w in MAT_WIDTHS for s in "us"]


def routines(block: str = "multiplier") -> list[str]:
    """Index order = routines[] in verilab_main.c (hand-written family first, then the compiler's), or the
    matrix program's opt[] + naive[] tables."""
    if _bench(block)["bench"] == "mat":
        return MAT_ROUTINES
    hand = _bench(block)["prefix_hand"]
    return [f"{hand}_{s}{w}" for w in WIDTHS for s in "us"] + [f"c_{s}{w}" for w in WIDTHS for s in "us"]


ROUTINES = [f"sa_{s}{w}" for w in WIDTHS for s in "us"] + [f"c_{s}{w}" for w in WIDTHS for s in "us"]   # multiplier
# mailbox layout (32-bit words), = vl_mbox_t in verilab_main.c
MB_MAGIC, MB_STATUS, MB_NROUT, MB_ROUT, MB_REPEAT, MB_A, MB_B, MB_CAL, MB_CYC, MB_P = 0, 1, 2, 3, 5, 6, 10, 14, 30, 62
MB_WORDS, NCAL, MAXREP, MAXROUT = 78, 16, 16, 2
VL_MAGIC = 0x56E1AB01
# matrix mailbox, = vl_mbox_t in verilab_mat.c
MAT_MB = {"magic": 0, "status": 1, "nrout": 2, "rout": 3, "repeat": 5, "n": 6, "w": 7, "sgn": 8, "a": 9, "b": 58,
          "cal": 107, "caln": 123, "cyc": 139, "c": 171, "words": 367, "maxe": 49}
MAT_MAGIC = 0x56E1AB03
# per benchmark: (first request word, words in the mailbox)
LAYOUT = {"mul": (MB_NROUT, MB_WORDS), "div": (MB_NROUT, MB_WORDS), "mat": (MAT_MB["nrout"], MAT_MB["words"])}
CHECK_VERSION = b"3"          # bump when the build checks change (forces a rebuild + new comparison)
_build_lock = threading.Lock()


def _sw() -> dict:
    return src.registry()["software"]


def _bench(block: str) -> dict:
    b = src.block_def(block).get("software_results")
    if not b:
        raise JobError("bad_input", f"The {block} block has no Nios V software baseline")
    return b


def _paths(block: str = "multiplier") -> dict:
    sw = SOURCE_ROOT / _sw()["folder"]
    b = _bench(block)
    return {"sw": sw, "src": sw / b["src_dir"], "sopcinfo": sw / "hw" / "niosv_sys.sopcinfo",
            "sof": sw / "output_files" / "niosv_baseline.sof", "build_sw": sw / "scripts" / "build_sw.py",
            "ref_dis": sw / b["ref_dis"], "source": sw / b["src_dir"] / b["source"],
            "header": sw / b["src_dir"] / b["header"], "out": NIOS_DIR / b["bench"], "bench": b["bench"],
            "nop": b["nop"], "main": NIOS_SRC / b.get("main", "verilab_main.c")}


def _bsp_settings(bsw, bench: str) -> dict:
    """The design project's BSP settings for a benchmark (build_sw.py BSP_SETTINGS + BENCHES[bench] extras)."""
    extra = {}
    benches = getattr(bsw, "BENCHES", None)
    if benches and bench in benches:
        extra = benches[bench][4]
    return {**bsw.BSP_SETTINGS, **extra}


def _source_build_sw():
    """The design project's build_sw.py as a module (BSP settings, FORBIDDEN, TOOLCHAIN); its main() is not run."""
    p = _paths()["build_sw"]
    if not p.exists():
        raise JobError("source_missing", f"{p} not found", "Check VERILAB_SOURCE_ROOT")
    spec = importlib.util.spec_from_file_location("verilab_src_build_sw", p)
    mod = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(mod)
    return mod


# --------------------------------------------------------------------------- build
def _cmakelists(bsp: Path, srcdir: Path, source: str = "mul_sw.c", div: bool = False, main: Path = MAIN_C) -> str:
    define = "\ntarget_compile_definitions(verilab.elf PRIVATE VL_BENCH_DIV)" if div else ""
    return f"""# Generated by VeriLab: {main.name} + the design project's unchanged {source}
cmake_minimum_required(VERSION 3.14)
add_subdirectory({bsp.as_posix()} bsp)
include({(bsp / 'toolchain.cmake').as_posix()})
project(verilab_nios)
enable_language(ASM)
enable_language(C)
add_executable(verilab.elf)
target_sources(verilab.elf PRIVATE
    {main.as_posix()}
    {(srcdir / source).as_posix()})
target_include_directories(verilab.elf PRIVATE {srcdir.as_posix()}){define}
target_link_libraries(verilab.elf PRIVATE
    -T "${{BspLinkerScript}}" -nostdlib
    "${{ExtraArchiveLibraries}}"
    -Wl,--start-group "${{BspLibraryName}}" -lc -lgcc -lm -Wl,--end-group)
"""


def _routine_code(dis: str) -> dict[str, list[str]]:
    """Disassembly per function, with absolute addresses dropped (kept: mnemonic, registers, <symbol+off>)."""
    out: dict[str, list[str]] = {}
    cur = None
    for line in dis.splitlines():
        m = re.match(r"^[0-9a-f]+ <([\w.]+)>:$", line)
        if m:
            cur = m[1]
            out[cur] = []
            continue
        if cur is None:
            continue
        m = re.match(r"^\s+[0-9a-f]+:\s+(?:[0-9a-f]{4,8}\s+)+(\S+)\s*(.*)$", line)
        if m:
            operands = re.sub(r"\b[0-9a-f]+ (<[^>]+>)", r"\1", m[2].strip())   # drop absolute targets
            out[cur].append(f"{m[1]} {operands}")
        elif not line.strip():
            cur = None
    return {k: _symbolic_addresses(v) for k, v in out.items()}


def _symbolic_addresses(code: list[str]) -> list[str]:
    """Data addresses depend on where the linker put a table (e.g. libgcc's __clz_tab), not on the code:
    'lui a5,0x5' + 'add a5,a5,-1936 # <__clz_tab>' becomes 'lui a5,%hi(__clz_tab)' + 'add a5,a5,%lo(__clz_tab)'."""
    code = list(code)
    for i, ins in enumerate(code):
        m = re.match(r"^(\w+) (\w+),(\w+),-?(?:0x)?[0-9a-f]+ # <([\w.]+)>$", ins)
        if not m:
            continue
        op, rd, rs, sym = m.groups()
        code[i] = f"{op} {rd},{rs},%lo({sym})"
        for j in range(i - 1, max(i - 5, -1), -1):
            mm = re.match(rf"^lui {rs},(?:0x)?[0-9a-f]+$", code[j])
            if mm:
                code[j] = f"lui {rs},%hi({sym})"
                break
    return code


def _cmake_for(p: dict) -> str:
    return _cmakelists(p["out"] / "bsp", p["src"], p["source"].name, p["bench"] == "div", p["main"])


def _hash_inputs(bsw, p: dict) -> str:
    h = hashlib.sha1(json.dumps(_bsp_settings(bsw, p["bench"]), sort_keys=True).encode() + CHECK_VERSION)
    for f in (p["main"], p["source"], p["header"], p["sopcinfo"]):
        h.update(f.read_bytes())
    h.update(_cmake_for(p).encode())
    return h.hexdigest()[:12]


def build(ctx: JobContext | None = None, block: str = "multiplier") -> dict:
    """Build (or reuse) VeriLab's Nios V program for a block. Returns build_info (elf, mailbox address, checks)."""
    log = ctx.log if ctx else (lambda s: None)
    p = _paths(block)
    for k in ("sopcinfo", "src", "source"):
        if not p[k].exists():
            raise JobError("source_missing", f"{p[k]} not found in the design project")
    bsw = _source_build_sw()
    settings = _bsp_settings(bsw, p["bench"])
    with _build_lock:
        nios = assert_writable(p["out"])
        info_f = nios / "build_info.json"
        key = _hash_inputs(bsw, p)
        if info_f.exists():
            info = json.loads(info_f.read_text())
            if info.get("key") == key and Path(info["elf"]).exists():
                log(f"VeriLab Nios program up to date ({info['key']})")
                return info | {"cached": True}
        t0 = time.time()

        def run(cmd: list, cwd: Path | None = None, timeout: float = 300) -> str:
            env = tool_env()
            exe = shutil.which(str(cmd[0]), path=env["PATH"]) or str(cmd[0])
            if ctx:
                code, out = ctx.run([exe, *cmd[1:]], cwd=cwd or nios, timeout=timeout)
            else:
                r = subprocess.run([exe, *map(str, cmd[1:])], cwd=cwd or nios, env=env, capture_output=True, text=True,
                                   errors="replace", timeout=timeout, creationflags=NO_WINDOW)
                code, out = r.returncode, r.stdout + r.stderr
            if code != 0:
                tail = " ".join(out.strip().splitlines()[-2:])[-300:]
                raise JobError("nios_build_failed", f"{Path(str(cmd[0])).name} failed: {tail}", "See the job log")
            return out

        nios.mkdir(parents=True, exist_ok=True)
        bsp = nios / "bsp"
        sop_hash = hashlib.sha1(p["sopcinfo"].read_bytes() + json.dumps(settings, sort_keys=True).encode()).hexdigest()
        mark = bsp / ".source"
        if not (bsp / "settings.bsp").exists() or (mark.read_text() if mark.exists() else "") != sop_hash:
            shutil.rmtree(bsp, ignore_errors=True)
            bsp.mkdir()
            log("generating the HAL BSP from the design project's .sopcinfo (≈20 s)")
            cmd = [find_tool("niosv-bsp", "niosv"), "-c", f"-s={p['sopcinfo'].as_posix()}", "-t=hal"]
            cmd += [f"--cmd=set_setting {k} {v}" for k, v in settings.items()]
            run(cmd + [(bsp / "settings.bsp").as_posix()])
            mark.write_text(sop_hash)
        app, out_dir = nios / "app", nios / "build"
        shutil.rmtree(app, ignore_errors=True)
        shutil.rmtree(out_dir, ignore_errors=True)
        app.mkdir()
        (app / "CMakeLists.txt").write_text(_cmake_for(p), encoding="utf-8")
        run(["cmake", "-G", "Unix Makefiles", "-DCMAKE_BUILD_TYPE=Release", "-B", out_dir.as_posix(), "-S", app.as_posix()])
        run(["make", "-C", out_dir.as_posix(), "-j4"])
        elf = out_dir / "verilab.elf"
        tc = Path(bsw.TOOLCHAIN)
        dis = run([tc / "riscv32-unknown-elf-objdump.exe", "-d", elf.as_posix()])
        (out_dir / "verilab.dis").write_text(dis, encoding="utf-8")
        bad = [ln for ln in dis.splitlines() if bsw.FORBIDDEN.search(ln)]
        if bad:
            raise JobError("nios_build_failed", f"{len(bad)} multiply/divide instructions in the image (must be RV32I only)")
        size = re.search(r"^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)", run([tc / "riscv32-unknown-elf-size.exe", elf.as_posix()]), re.M)
        nm = run([tc / "riscv32-unknown-elf-nm.exe", "-S", elf.as_posix()])
        m = re.search(r"^([0-9a-f]+) ([0-9a-f]+) [bBdD] verilab_mbox$", nm, re.M)
        if not m or int(m[2], 16) != LAYOUT[p["bench"]][1] * 4:
            raise JobError("nios_build_failed", "verilab_mbox not found or has an unexpected size")
        # faithfulness: every routine as in the design project's own build
        same: dict[str, bool | None] = {}
        ref = p["ref_dis"]
        if ref.exists():
            ref_text = ref.read_text(encoding="utf-8", errors="replace")
            a, b = _routine_code(ref_text), _routine_code(dis)
            libgcc = sorted(set(bsw.LIBGCC.findall(ref_text))) if hasattr(bsw, "LIBGCC") else ["__mulsi3", "__muldi3"]
            nops = [p["nop"]] + (["mmn_nop"] if p["bench"] == "mat" else [])
            for r in routines(block) + nops:                # the measured routines: must exist and be identical
                same[r] = (a.get(r) == b.get(r)) if r in a else None
            for r in libgcc:                               # libgcc helpers that both images link (the source's own
                if r in a and r in b:                      # program may link more, e.g. for printing results)
                    same[r] = a[r] == b[r]
        info = {"key": key, "bench": p["bench"], "elf": elf.as_posix(), "mbox": int(m[1], 16), "built_at": time.time(),
                "build_s": round(time.time() - t0, 1),
                "size": {"text": int(size[1]), "data": int(size[2]), "bss": int(size[3])} if size else None,
                "reference_build": ref.exists(), "identical": same,
                "all_identical": bool(same) and all(v is not False for v in same.values())}
        info_f.write_text(json.dumps(info, indent=1), encoding="utf-8")
        log(f"built in {info['build_s']} s; routines identical to the design project's build: {info['all_identical']}")
        return info | {"cached": False}


# --------------------------------------------------------------------------- planning
def plan(params: dict) -> dict:
    block = str(params.get("block") or "multiplier")
    o = block_op(block)
    _bench(block)
    try:
        a = parse_int(params.get("a"), o.names[0])
        b = parse_int(params.get("b"), o.names[1])
    except OperandError as e:
        raise JobError(e.code, str(e)) from e
    signed = a < 0 or b < 0 or bool(params.get("signed"))
    need = max(min_width(a, signed), min_width(b, signed))
    w = next((x for x in WIDTHS if x >= need), None)
    if w is None:
        raise JobError("too_large", f"The operands need {need} bits; the software routines go up to 128 bits",
                       "Use operands within ±2^127 (signed) or below 2^128 (unsigned)")
    if params.get("width"):
        w2 = int(params["width"])
        if w2 not in WIDTHS or w2 < need:
            raise JobError("bad_input", f"Width {w2} cannot hold the operands (need {need} bits)")
        w = w2
    s = "s" if signed else "u"
    names = [f"c_{s}{w}", f"{_bench(block)['prefix_hand']}_{s}{w}"]   # compiler first: the primary reference
    stored = {r["name"]: r for r in src.software_baseline(block)}
    repeat = int(params.get("repeat") or 4)
    if not 1 <= repeat <= MAXREP:
        raise JobError("bad_input", f"repeat must be 1..{MAXREP}")
    ea, eb = encode(a, w), encode(b, w)
    exp = o.describe(o.golden(ea, eb, w, w, signed, signed), w, w, signed, signed)
    return {
        "block": block, "symbol": o.symbol,
        "a": str(a), "b": str(b), "width": w, "signed": signed, "routines": names, "repeat": repeat,
        "operands": {"a": {"value": str(a), "signed": signed, **fmt_bits(ea, w)},
                     "b": {"value": str(b), "signed": signed, **fmt_bits(eb, w)}},
        "expected": {**exp, **(exp.get("product") or {})},
        "special": special_case(block, a, b, w, signed),
        "stored": {n: {k: stored[n].get(k) for k in ("net_min", "net_mean", "net_max", "vectors", "errors", "cal_cycles")}
                   for n in names if n in stored},
        "force_program": bool(params.get("force_program", False)),
    }


# --------------------------------------------------------------------------- running
def _words(v: int, n: int) -> list[int]:
    return [(v >> (32 * i)) & 0xFFFFFFFF for i in range(n)]


def _start_server(ctx: JobContext) -> tuple[subprocess.Popen, int]:
    exe = find_tool("ash-riscv-gdb-server", "niosv")
    if not exe:
        raise JobError("tool_missing", "ash-riscv-gdb-server not found", "Install RiscFree (comes with Quartus 25.1std)")
    cmd = [str(exe), "--auto-detect", "true", "--probe-type", "usb-blaster-2", "--device", f"0x{EXPECTED_JTAG_ID}",
           "--core-number", "0"]
    ctx.log("$ " + " ".join(cmd))
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                            env=tool_env(), text=True, errors="replace", creationflags=NO_WINDOW,
                            cwd=assert_writable(NIOS_DIR))
    hw.register_pid(proc.pid)
    port_box: list[int] = []
    lines: list[str] = []

    def reader() -> None:
        assert proc.stdout is not None
        for ln in proc.stdout:
            ln = ln.rstrip()
            lines.append(ln)
            ctx.log(f"[gdb-server] {ln}")
            m = re.search(r"Waiting for debugger connection on port (\d+)", ln)
            if m and not port_box:
                port_box.append(int(m[1]))

    threading.Thread(target=reader, daemon=True).start()
    end = time.time() + 30
    while not port_box:
        try:
            ctx.check()
        except BaseException:
            _stop_server(proc)
            raise
        if proc.poll() is not None or time.time() > end:
            _stop_server(proc)
            err = next((ln for ln in lines if "rror" in ln), lines[-1] if lines else "no output")
            raise JobError("debugger_failed", f"The RISC-V debug server did not start: {err}",
                           "Is the Nios V system in the FPGA (reprogram) and the cable free?")
        time.sleep(0.05)
    return proc, port_box[0]


def _stop_server(proc: subprocess.Popen) -> None:
    if proc.poll() is None:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
    hw.unregister_pid(proc.pid)


def _request_words(p: dict) -> list[int]:
    """Mailbox words n_routines .. b[3] (offsets MB_NROUT..MB_B+3) for one request."""
    w = p["width"]
    ea, eb = encode(int(p["a"]), w), encode(int(p["b"]), w)
    table = routines(p.get("block") or "multiplier")
    rout = [table.index(n) for n in p["routines"]] + [0] * (MAXROUT - len(p["routines"]))
    return [len(p["routines"]), *rout, p["repeat"], *_words(ea, 4), *_words(eb, 4)]


def _gdb_script(elf: str, port: int, mbox: int, req_file: Path, out_file: Path, layout: tuple[int, int] = (MB_NROUT, MB_WORDS)) -> str:
    """Single memory accesses through the debug module cost ~1 s each, so the request is written
    with one 'restore' and the results are read with one 'dump' (block transfers, ~0.3 s)."""
    return f"""# VeriLab: one request through the RAM mailbox verilab_mbox @ 0x{mbox:x}
set pagination off
set confirm off
set arch riscv:rv32
set remotetimeout 60
file {elf}
target extended-remote localhost:{port}
load {elf}
set $mstatus &= ~(0x00000088)
tbreak main
continue
restore {req_file.as_posix()} binary 0x{mbox + 4 * layout[0]:x}
break verilab_done
continue
dump binary memory {out_file.as_posix()} 0x{mbox:x} 0x{mbox + 4 * layout[1]:x}
echo VERILAB_MBOX_DUMPED\\n
detach
"""


def _execute(ctx: JobContext, p: dict, block: str, request: list[int]) -> tuple[list[int], dict, dict]:
    """check board -> build -> program the Nios system (skipped if loaded) -> debug server -> GDB: load, write the
    request words, run to verilab_done(), read the whole mailbox back. Returns (mailbox words, build info, timing)."""
    paths = _paths(block)
    layout = LAYOUT[paths["bench"]]
    st = F.board_state
    timing: dict = {"programmed": False}
    if MOCK_BOARD:
        return _mock_execute(ctx, p, block, paths, timing)

    ctx.step("check board", "looking for the DE0-Nano")
    c = envcheck.board_check_now()
    ctx.log(f"board: {c.state} - {c.detail}")
    if c.state == "error":
        raise JobError("no_cable" if "not detected" in c.detail else "board_error", c.detail, c.hint)
    if c.state == "warn" and (c.data or {}).get("busy") == "other":
        raise JobError("cable_busy", c.detail, c.hint)
    if not paths["sof"].exists():
        raise JobError("source_missing", "niosv_baseline.sof is not built in the design project",
                       "Build it there: python nios-v_software_baseline/scripts/build_hw.py")
    ctx.progress(0.05)

    ctx.step("build program", f"{paths['main'].name} + design-project {paths['source'].name}")
    t0 = time.time()
    info = build(ctx, block)
    timing.update(build_cached=info["cached"], build_s=round(time.time() - t0, 1))
    ctx.detail("up to date" if info["cached"] else f"built in {info['build_s']} s")
    ctx.progress(0.3)

    sof = paths["sof"].resolve()
    gdb = find_tool("riscv32-unknown-elf-gdb", "niosv")
    if not gdb:
        raise JobError("tool_missing", "riscv32-unknown-elf-gdb not found", "Install RiscFree")
    wd = ctx.workdir
    wd.mkdir(parents=True, exist_ok=True)
    req_f, out_f, script = wd / "request.bin", wd / "mailbox.bin", wd / "run.gdb"
    req_f.write_bytes(struct.pack(f"<{len(request)}I", *request))
    for attempt in (1, 2):
        ctx.step("program FPGA", "niosv_baseline.sof (Nios V/m system)")
        if st.loaded(sof) and not p["force_program"] and attempt == 1:
            ctx.detail("already loaded")
        else:
            st.close_link()                               # the bench link cannot outlive the bitstream
            t0 = time.time()
            code, out = ctx.run(F.program_cmd(sof), timeout=120)
            if code != 0:
                st.forget()
                e = F.explain_program_failure(out)
                raise JobError(e.code, e.message, e.hint)
            st.mark_programmed(sof)
            timing.update(programmed=True, program_s=round(time.time() - t0, 2))
        ctx.progress(0.45)
        try:
            ctx.step("start debugger", "ash-riscv-gdb-server")
            t0 = time.time()
            server, port = _start_server(ctx)
            timing["server_s"] = round(time.time() - t0, 2)
            try:
                ctx.step("load & run", "load ELF, write the mailbox, run to verilab_done()")
                ctx.progress(0.55)
                out_f.unlink(missing_ok=True)
                script.write_text(_gdb_script(info["elf"], port, info["mbox"], req_f, out_f, layout), encoding="utf-8")
                t0 = time.time()
                code, out = ctx.run([gdb, "-batch", "-nx", "-x", script.as_posix()], timeout=90)
                timing["gdb_s"] = round(time.time() - t0, 2)
            finally:
                _stop_server(server)
            if "Error in sourced command file" in out or "VERILAB_MBOX_DUMPED" not in out or not out_f.exists():
                err = next((ln.strip() for ln in out.splitlines() if "rror" in ln or "Cannot" in ln), "no mailbox read-back")
                raise JobError("nios_run_failed", f"GDB: {err[:300]}", "Re-plug the board and retry")
            break
        except JobError as e:
            st.forget()                                   # FPGA contents unknown now
            if attempt == 1 and not timing["programmed"] and e.code in ("debugger_failed", "nios_run_failed"):
                ctx.log(f"{e.message}; the FPGA may not hold the Nios V system - reprogramming")
                continue
            raise
    ctx.progress(0.9)
    raw_mb = out_f.read_bytes()
    words = layout[1]
    if len(raw_mb) != 4 * words:
        raise JobError("nios_run_failed", f"Mailbox read-back incomplete ({len(raw_mb)} of {4 * words} bytes)")
    mb = list(struct.unpack(f"<{words}I", raw_mb))
    magic = MAT_MAGIC if paths["bench"] == "mat" else VL_MAGIC
    if mb[0] != magic:
        raise JobError("nios_run_failed", f"The program did not start (magic 0x{mb[0]:08x})", "Retry with 'always reprogram'")
    if mb[1] != 1:
        raise JobError("nios_bad_request", f"The program rejected the request (status {mb[1]})")
    return mb, info, timing


def run_nios(ctx: JobContext, p: dict) -> dict:
    block = p.get("block") or "multiplier"
    o = block_op(block)
    mb, info, timing = _execute(ctx, p, block, _request_words(p))
    ctx.step("verify", "comparing with Python's exact integer " + ("quotient and remainder" if block == "divider" else "product"))
    w, signed = p["width"], p["signed"]
    cal = mb[MB_CAL:MB_CAL + NCAL]
    cal0 = statistics.median_low(cal)
    ea, eb = encode(int(p["a"]), w), encode(int(p["b"]), w)
    exp = o.golden(ea, eb, w, w, signed, signed)
    stored = p.get("stored", {})
    ha, hb = (f"{encode(int(p[k]), w):0{w // 4}x}" for k in ("a", "b"))
    results = []
    for i, name in enumerate(p["routines"]):
        raw = mb[MB_CYC + i * MAXREP: MB_CYC + i * MAXREP + p["repeat"]]
        pw = mb[MB_P + 8 * i: MB_P + 8 * i + 8]
        prod = sum(x << (32 * k) for k, x in enumerate(pw)) & ((1 << (2 * w)) - 1)
        net = [r - cal0 for r in raw]
        s = stored.get(name) or {}
        same_vec = next((r for r in src.software_raw(name, block) if str(r["a"]).lower() == ha and str(r["b"]).lower() == hb), None)
        comp = name.startswith("c_")
        res = o.describe(prod, w, w, signed, signed)
        results.append({
            "name": name, "impl": "compiler" if comp else ("shift_sub" if block == "divider" else "shift_add"),
            "label": ("compiler / %" if block == "divider" else "compiler *") if comp else
                     ("hand-written shift-and-subtract" if block == "divider" else "hand-written shift-and-add"),
            **res,
            "match": prod == exp, "raw_cycles": raw, "net_cycles": net,
            "net_min": min(net), "net_max": max(net), "deterministic": len(set(net)) == 1,
            "time_us": net[0] / CLK_HZ * 1e6,
            "stored": s or None,
            "within_stored_range": (s.get("net_min") is not None and s["net_min"] <= min(net) and max(net) <= s["net_max"]) if s else None,
            # the same operands were measured in the stored baseline: its cycles for this exact vector
            "stored_same_vector": None if same_vec is None else {
                "idx": same_vec["idx"], "kind": same_vec["kind"], "net_cycles": same_vec["net_cycles"],
                "equal": same_vec["net_cycles"] == net[0]},
        })
    # fastest hardware at this width: measured on the board first; a derived (formula) value only if no
    # design was measured at this width, and never one that misses 50 MHz timing (HANDOFF §7)
    hw_rows = [r for r in src.summary(block) if r["width"] == w and r["kind"] != "sw" and r.get("board_latency_cycles")]
    measured = [r for r in hw_rows if r.get("board_source") == "board"]
    derived = [r for r in hw_rows if r.get("board_source") == "formula" and r.get("meets_50mhz") == 1]
    fastest = min(measured or derived, key=lambda r: (r["board_latency_cycles"], r.get("le") or 0), default=None)
    return {
        "target": "nios", "block": block, "symbol": o.symbol, "label": "Nios V/m software", "width": w, "signed": signed,
        "operands": p["operands"], "expected": p["expected"], "special": p.get("special"),
        "routines": results, "all_correct": all(r["match"] for r in results),
        "calibration": {"cycles": cal, "median": cal0, "stored": next((s.get("cal_cycles") for s in stored.values() if s), None)},
        "clk_mhz": CLK_HZ / 1e6,
        "hardware_reference": None if not fastest else {
            "design": fastest["design"], "label": fastest["label"], "width": w,
            "board_latency_cycles": fastest["board_latency_cycles"], "board_source": fastest.get("board_source")},
        "program": {"identical_to_baseline": info.get("all_identical"), "reference_build": info.get("reference_build"),
                    "size": info.get("size"), "cached": info.get("cached")},
        "timing": timing,
    }


manager.register(JobKind(
    kind="nios.multiply", lane="board", runner=run_nios, validate=lambda q: plan({**q, "block": "multiplier"}),
    timeout_s=300, steps=STEPS,
    title=lambda p: f"Nios V/m software · {p['a']} × {p['b']} · {p['routines'][0]} & {p['routines'][1]}",
))
manager.register(JobKind(
    kind="nios.divide", lane="board", runner=run_nios, validate=lambda q: plan({**q, "block": "divider"}),
    timeout_s=300, steps=STEPS,
    title=lambda p: f"Nios V/m software · {p['a']} ÷ {p['b']} · {p['routines'][0]} & {p['routines'][1]}",
))


# --------------------------------------------------------------------------- matrix multiplication
def plan_matrix(params: dict) -> dict:
    """The optimised routine mm_<s><W>_<N> (primary reference) and the straightforward mmn_<s><W> for the matrices."""
    from . import matrix as M
    q = M.parse(params)
    n, w, sg = q["n"], q["w"], q["signed"]
    s = "s" if sg else "u"
    names = [f"mm_{s}{w}_{n}", f"mmn_{s}{w}_{n}"]
    stored = {r["name"]: r for r in src.software_baseline("matrix")}
    repeat = int(params.get("repeat") or 2)
    if not 1 <= repeat <= MAXREP:
        raise JobError("bad_input", f"repeat must be 1..{MAXREP}")
    return {"block": "matrix", "symbol": "×", "n": n, "w": w, "signed": sg, "width": w, "cw": 2 * w + M.clog2(n),
            "a": M._mat_str(q["a"]), "b": M._mat_str(q["b"]), "expected": {"c": M._mat_str(M.product(q["a"], q["b"]))},
            "macs": n ** 3, "routines": names, "repeat": repeat,
            "stored": {nm: {k: stored[nm].get(k) for k in ("net_min", "net_mean_random", "net_max", "matrices", "errors", "cal_cycles",
                                                            "cycles_per_mac_random")} for nm in names if nm in stored},
            "force_program": bool(params.get("force_program", False))}


def _mat_request(p: dict) -> list[int]:
    """Mailbox words n_routines .. b[48] (offsets 2..106 of vl_mbox_t in verilab_mat.c)."""
    n, w = p["n"], p["w"]
    idx = [MAT_ROUTINES.index(nm if nm.startswith("mm_") else nm.rsplit("_", 1)[0]) for nm in p["routines"]]
    flat = lambda m: [encode(int(v), w) for r in m for v in r] + [0] * (MAT_MB["maxe"] - n * n)  # noqa: E731
    return [len(idx), *idx, *([0] * (MAXROUT - len(idx))), p["repeat"], n, w, int(p["signed"]), *flat(p["a"]), *flat(p["b"])]


def run_nios_matrix(ctx: JobContext, p: dict) -> dict:
    from . import matrix as M
    mb, info, timing = _execute(ctx, p, "matrix", _mat_request(p))
    ctx.step("verify", "comparing every element with Python's exact integers")
    n, w, sg = p["n"], p["w"], p["signed"]
    o = MAT_MB
    cal, caln = mb[o["cal"]:o["cal"] + NCAL], mb[o["caln"]:o["caln"] + NCAL]
    cal0, caln0 = statistics.median_low(cal), statistics.median_low(caln)
    exp = p["expected"]["c"]
    results = []
    for i, name in enumerate(p["routines"]):
        raw = mb[o["cyc"] + i * MAXREP: o["cyc"] + i * MAXREP + p["repeat"]]
        cw = mb[o["c"] + i * 2 * o["maxe"]: o["c"] + (i + 1) * 2 * o["maxe"]]
        vals = [decode_s64(cw[2 * x] | (cw[2 * x + 1] << 32)) for x in range(n * n)]
        c = [[str(vals[r * n + j]) for j in range(n)] for r in range(n)]
        opt = name.startswith("mm_")
        net = [r - (cal0 if opt else caln0) for r in raw]
        s = p.get("stored", {}).get(name) or {}
        wrong = [[r, j] for r in range(n) for j in range(n) if c[r][j] != exp[r][j]]
        results.append({
            "name": name, "impl": "optimised" if opt else "straightforward",
            "label": "optimised C" if opt else "straightforward C (i-j-k loop)",
            "c": c, "match": not wrong, "wrong": wrong, "raw_cycles": raw, "net_cycles": net,
            "net_min": min(net), "net_max": max(net), "deterministic": len(set(net)) == 1,
            "time_us": net[0] / CLK_HZ * 1e6, "cycles_per_mac": net[0] / n ** 3,
            "stored": s or None,
            "within_stored_range": (s.get("net_min") is not None and s["net_min"] <= min(net) and max(net) <= s["net_max"]) if s else None,
            "stored_same_vector": None,
        })
    hw_rows = [r for r in src.summary("matrix") if r["kind"] != "sw" and r["n"] == n and r["width"] == w
               and bool(r.get("signed")) == sg and r.get("board_latency_cycles") and r.get("fit") != 0]
    fastest = min(hw_rows, key=lambda r: (r["board_latency_cycles"], r.get("le") or 0), default=None)
    return {
        "target": "nios", "block": "matrix", "symbol": "×", "label": "Nios V/m software", "n": n, "w": w, "width": w, "signed": sg,
        "a": p["a"], "b": p["b"], "expected": p["expected"], "macs": p["macs"],
        "routines": results, "all_correct": all(r["match"] for r in results),
        "calibration": {"cycles": cal, "median": cal0, "naive_cycles": caln, "naive_median": caln0,
                        "stored": next((s.get("cal_cycles") for s in p.get("stored", {}).values() if s), None)},
        "clk_mhz": CLK_HZ / 1e6,
        "hardware_reference": None if not fastest else {
            "design": fastest["design"], "label": fastest["label"], "width": w, "n": n,
            "board_latency_cycles": fastest["board_latency_cycles"], "board_ii_cycles": fastest.get("board_ii_cycles"),
            "board_source": "board"},
        "program": {"identical_to_baseline": info.get("all_identical"), "reference_build": info.get("reference_build"),
                    "size": info.get("size"), "cached": info.get("cached")},
        "timing": timing,
    }


def decode_s64(v: int) -> int:
    return v - (1 << 64) if v >> 63 else v


manager.register(JobKind(
    kind="nios.matmul", lane="board", runner=run_nios_matrix, validate=plan_matrix, timeout_s=300, steps=STEPS,
    title=lambda p: f"Nios V/m software · {p['n']}×{p['n']} matrices ({p['w']}-bit) · {p['routines'][0]} & {p['routines'][1]}",
))


# --------------------------------------------------------------------------- mock-board mode
def _stored_net(block: str, name: str, ha: str | None = None, hb: str | None = None) -> int:
    """The stored cycles of a routine: of the same operands if the baseline measured them, else its mean."""
    if ha is not None:
        same = next((r for r in src.software_raw(name, block) if str(r.get("a")).lower() == ha and str(r.get("b")).lower() == hb), None)
        if same:
            return int(same["net_cycles"])
    row = next((r for r in src.software_baseline(block) if r["name"] == name), {})
    return int(round(row.get("net_mean") or row.get("net_mean_random") or row.get("net_min") or 0))


def _mock_execute(ctx: JobContext, p: dict, block: str, paths: dict, timing: dict) -> tuple[list[int], dict, dict]:
    """VERILAB_MOCK_BOARD=1: the steps without hardware; the mailbox holds the exact results and the stored cycles."""
    ctx.step("check board", "mock board: no hardware")
    ctx.step("build program", "mock: not built")
    ctx.skip("program FPGA", "mock board")
    ctx.skip("start debugger", "mock board")
    ctx.step("load & run", "emulated: exact results, stored cycle counts")
    cal = int(next((r.get("cal_cycles") for r in src.software_baseline(block) if r.get("cal_cycles")), 18) or 18)
    info = {"all_identical": None, "reference_build": False, "size": None, "cached": True}
    timing.update(mock=True, build_cached=True, build_s=0.0)
    if paths["bench"] == "mat":
        from . import matrix as M
        o = MAT_MB
        mb = [0] * o["words"]
        mb[o["magic"]], mb[o["status"]] = MAT_MAGIC, 1
        for i in range(NCAL):
            mb[o["cal"] + i] = mb[o["caln"] + i] = cal
        c = M.product([[int(v) for v in r] for r in p["a"]], [[int(v) for v in r] for r in p["b"]])
        for i, name in enumerate(p["routines"]):
            for k in range(p["repeat"]):
                mb[o["cyc"] + i * MAXREP + k] = cal + _stored_net(block, name)
            for x, v in enumerate(val for row in c for val in row):
                u = v & ((1 << 64) - 1)
                mb[o["c"] + i * 2 * o["maxe"] + 2 * x], mb[o["c"] + i * 2 * o["maxe"] + 2 * x + 1] = u & 0xFFFFFFFF, u >> 32
        return mb, info, timing
    o = block_op(block)
    w, sg = p["width"], p["signed"]
    ea, eb = encode(int(p["a"]), w), encode(int(p["b"]), w)
    res = o.golden(ea, eb, w, w, sg, sg)
    ha, hb = f"{ea:0{w // 4}x}", f"{eb:0{w // 4}x}"
    mb = [0] * MB_WORDS
    mb[MB_MAGIC], mb[MB_STATUS] = VL_MAGIC, 1
    for i in range(NCAL):
        mb[MB_CAL + i] = cal
    for i, name in enumerate(p["routines"]):
        for k in range(p["repeat"]):
            mb[MB_CYC + i * MAXREP + k] = cal + _stored_net(block, name, ha, hb)
        for k in range(8):
            mb[MB_P + 8 * i + k] = (res >> (32 * k)) & 0xFFFFFFFF
    return mb, info, timing
