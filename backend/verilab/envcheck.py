"""Environment checks: tools, Questa licence, USB-Blaster / FPGA, Nios V toolchain, board builds.

Fast checks (file existence, jtagconfig, process list) run on every request (board results are
cached for a couple of seconds). Slow checks (tool versions, Questa licence checkout) run in a
background thread at startup and on demand, and their last result is reported meanwhile.
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
import time
from dataclasses import asdict, dataclass, field
from typing import Literal

from . import hw
from .config import ALTERA_ROOT, EXPECTED_JTAG_ID, JTAG_CABLE, RUNTIME_DIR, SOURCE_ROOT, assert_writable
from .config import MOCK_BOARD
from .data import source as src
from .live.fpga import board_state
from .tools import find_tool, license_env, run

State = Literal["ok", "warn", "error", "checking", "unknown", "blocked"]


@dataclass
class Check:
    id: str
    group: str
    label: str
    state: State
    detail: str = ""
    hint: str = ""
    checked_at: float = field(default_factory=time.time)
    data: dict | None = None


# --------------------------------------------------------------------------- slow checks (background)
_slow: dict[str, Check] = {}
_slow_lock = threading.Lock()
_slow_thread: threading.Thread | None = None


def _set_slow(c: Check) -> None:
    with _slow_lock:
        _slow[c.id] = c


def _quartus_version() -> Check:
    sh = find_tool("quartus_sh", "quartus")
    if not sh:
        return Check("quartus_version", "quartus", "Quartus version", "error", "quartus_sh not found",
                     f"Install Quartus Prime Lite or set VERILAB_ALTERA_ROOT (now {ALTERA_ROOT})")
    r = run([sh, "--version"], timeout=60)
    m = re.search(r"Version\s+([\d.]+\S*\s+Build\s+\d+)", r.out)
    if m:
        return Check("quartus_version", "quartus", "Quartus version", "ok", f"Quartus Prime {m[1]}")
    return Check("quartus_version", "quartus", "Quartus version", "warn", r.error or r.out.strip()[-200:])


def _questa_version() -> Check:
    vsim = find_tool("vsim", "questa")
    if not vsim:
        return Check("questa_version", "questa", "Questa version", "error", "vsim not found",
                     "Install Questa Altera Starter FPGA Edition with Quartus")
    r = run([vsim, "-version"], timeout=60)
    m = re.search(r"(Questa.*?vsim\s+\S+)", r.out)
    return Check("questa_version", "questa", "Questa version", "ok" if m else "warn",
                 m[1] if m else (r.error or r.out.strip()[-200:]))


def questa_license_check() -> Check:
    """Compile and run a one-line testbench in runtime/env/questa_license (a licence checkout)."""
    cid, label = "questa_license", "Questa licence"
    vlib, vlog, vsim = (find_tool(t, "questa") for t in ("vlib", "vlog", "vsim"))
    if not (vlib and vlog and vsim):
        return Check(cid, "questa", label, "error", "Questa tools not found")
    if not license_env():
        dat = sorted((ALTERA_ROOT / "licenses").glob("*.dat")) if (ALTERA_ROOT / "licenses").is_dir() else []
        hint = f"Set the user environment variable SALT_LICENSE_SERVER={dat[0]}" if dat else \
            "Get a free Questa Starter licence from the Intel/Altera licensing portal and set SALT_LICENSE_SERVER"
        return Check(cid, "questa", label, "error", "No SALT_LICENSE_SERVER / LM_LICENSE_FILE set", hint)
    d = assert_writable(RUNTIME_DIR / "env" / "questa_license")
    d.mkdir(parents=True, exist_ok=True)
    (d / "t.sv").write_text('module verilab_t; initial begin $display("VERILAB_OK"); $finish; end endmodule\n')
    t0 = time.time()
    out = ""
    for cmd in ([vlib, "work"], [vlog, "-quiet", "t.sv"], [vsim, "-c", "verilab_t", "-do", "run -all; quit -f"]):
        r = run(cmd, timeout=120, cwd=d)
        out += r.out
        if r.error:
            return Check(cid, "questa", label, "error", r.error)
    if "VERILAB_OK" in out:
        return Check(cid, "questa", label, "ok", f"licence checked out ({time.time() - t0:.1f} s test run)",
                     data={"vars": list(license_env())})
    if "Unable to checkout a license" in out or "license" in out.lower():
        return Check(cid, "questa", label, "error", "Licence checkout failed",
                     "Check that SALT_LICENSE_SERVER points at a valid licence file for this PC (NIC ID)")
    return Check(cid, "questa", label, "error", "Test simulation failed", out.strip()[-300:])


def _run_slow(deep: bool) -> None:
    for fn in (_quartus_version, _questa_version) + ((questa_license_check,) if deep else ()):
        try:
            _set_slow(fn())
        except Exception as e:  # noqa: BLE001 - report, never crash the server
            _set_slow(Check(fn.__name__.strip("_"), "app", fn.__name__, "error", f"check crashed: {e}"))


def start_slow_checks(deep: bool = True) -> bool:
    """Start the background checks unless they are already running. Returns True if started."""
    global _slow_thread
    with _slow_lock:
        if _slow_thread and _slow_thread.is_alive():
            return False
        for cid, grp, lbl in (("quartus_version", "quartus", "Quartus version"),
                              ("questa_version", "questa", "Questa version"),
                              ("questa_license", "questa", "Questa licence")):
            if deep or cid != "questa_license":
                prev = _slow.get(cid)
                _slow[cid] = Check(cid, grp, lbl, "checking", prev.detail if prev else "")
        _slow_thread = threading.Thread(target=_run_slow, args=(deep,), daemon=True, name="verilab-envcheck")
        _slow_thread.start()
        return True


# --------------------------------------------------------------------------- fast checks
def _tool_checks() -> list[Check]:
    groups = {   # check group -> (label, [(tool, folder group in tools.TOOL_DIRS)])
        "quartus": ("Quartus tools", [(t, "quartus") for t in ("quartus_pgm", "quartus_stp", "jtagconfig", "quartus_sh")]),
        "questa": ("Questa tools", [(t, "questa") for t in ("vlib", "vlog", "vsim")]),
        # VeriLab's Nios program: BSP + CMake build, GDB through the Ashling server (no JTAG UART terminal)
        "nios": ("Nios V toolchain", [(t, "niosv") for t in ("niosv-bsp", "riscv32-unknown-elf-gcc", "riscv32-unknown-elf-gdb",
                                                            "riscv32-unknown-elf-objdump", "ash-riscv-gdb-server", "cmake", "make")]),
    }
    out = []
    for grp, (label, tools) in groups.items():
        missing = [n for n, where in tools if not find_tool(n, where)]
        out.append(Check(f"{grp}_tools", grp, label, "error" if missing else "ok",
                         f"missing: {', '.join(missing)}" if missing else f"{len(tools)} tools found",
                         f"Expected under {ALTERA_ROOT} (set VERILAB_ALTERA_ROOT)" if missing else ""))
    return out


def _source_checks() -> list[Check]:
    meta = src.source_meta()
    if not meta["found"]:
        return [Check("source", "source", "Design project", "error", f"not found at {SOURCE_ROOT}",
                      "Set VERILAB_SOURCE_ROOT to the ip_design_analysis folder")]
    out = [Check("source", "source", "Design project", "ok",
                 f"{SOURCE_ROOT.name} @ {meta['commit_short'] or 'no git'}", data=meta)]
    try:
        per = {}
        for blk in src.registry()["blocks"]:
            if blk.get("projects") and blk.get("designs"):
                b = src.builds(blk["id"])
                per[blk["id"]] = (sum(x["sof_available"] for x in b), len(b))
        n = sum(v[0] for v in per.values())
        out.append(Check("board_builds", "board", "Board bitstreams", "ok" if n else "error",
                         "; ".join(f"{bid}: {a} of {t} configurations have a .sof" for bid, (a, t) in per.items()),
                         "" if n else "Build them in the design project (build_board.py)",
                         data={"available": n, "total": sum(v[1] for v in per.values()),
                               "per_block": {k: {"available": a, "total": t} for k, (a, t) in per.items()}}))
    except Exception as e:  # noqa: BLE001
        out.append(Check("board_builds", "board", "Board bitstreams", "error", str(e)))
    sw = src.registry()["software"]
    benches = [(b["id"], b["software_results"]) for b in src.registry()["blocks"] if b.get("software_results")]
    need = {"Nios .sof": f"{sw['folder']}/output_files/niosv_baseline.sof",
            "system .sopcinfo": f"{sw['folder']}/hw/niosv_sys.sopcinfo",
            **{f"C sources ({bid})": f"{sw['folder']}/{r['src_dir']}/{r['source']}" for bid, r in benches},
            "build_sw.py (BSP settings)": f"{sw['folder']}/scripts/build_sw.py"}
    missing = [k for k, v in need.items() if not (SOURCE_ROOT / v).exists()]
    out.append(Check("nios_files", "nios", "Nios V system files", "error" if missing else "ok",
                     f"missing: {', '.join(missing)}" if missing else "bitstream, .sopcinfo, C sources and BSP settings found"))
    parts, bad = [], []
    for bid, r in benches:
        info_f = RUNTIME_DIR / "nios" / r["bench"] / "build_info.json"
        if not info_f.exists():
            parts.append(f"{bid}: not built yet (built on the first run, ≈30 s)")
            continue
        try:
            info = json.loads(info_f.read_text())
            ident = info.get("all_identical")
            parts.append(f"{bid}: built ({info['size']['text'] + info['size']['data']:,} B), routines "
                         + ("identical to the baseline build" if ident else "NOT identical to the baseline build"
                            if ident is False else "not compared (no baseline build)"))
            if ident is False:
                bad.append(bid)
        except (OSError, ValueError, KeyError, TypeError):
            parts.append(f"{bid}: unreadable build info (rebuilt on the next run)")
    out.append(Check("nios_program", "nios", "VeriLab Nios programs", "warn" if bad else "ok", "; ".join(parts),
                     "Live cycle counts may differ from the stored baseline" if bad else ""))
    return out


# --------------------------------------------------------------------------- board / JTAG
JTAG_PROCS = {
    "quartus_pgm.exe": "Quartus programmer (command line)",
    "quartus_pgmw.exe": "Quartus Programmer window",
    "quartus_stp.exe": "Signal Tap / JTAG Tcl server",
    "quartus_stpw.exe": "Signal Tap window",
    "system-console.exe": "System Console",
    "juart-terminal.exe": "JTAG UART terminal",
    "nios2-terminal.exe": "Nios terminal",
    "niosv-download.exe": "Nios V download",
    "ash-riscv-gdb-server.exe": "RISC-V GDB server (RiscFree debug session)",
}
GUI_PROCS = {"quartus.exe": "Quartus GUI"}


def _processes() -> list[tuple[str, int]]:
    r = run(["tasklist", "/FO", "CSV", "/NH"], timeout=10)
    out = []
    for row in csv.reader(io.StringIO(r.out)):
        if len(row) >= 2 and row[1].isdigit():
            out.append((row[0].lower(), int(row[1])))
    return out


def parse_jtagconfig(text: str) -> dict:
    cables, cur = [], None
    for line in text.splitlines():
        if m := re.match(r"^\s*\d+\)\s+(.+?)\s*$", line):
            cur = {"name": m[1], "devices": [], "error": None}
            cables.append(cur)
        elif cur is not None and (m := re.match(r"^\s+([0-9A-F]{8})\s+(.+?)\s*$", line)):
            cur["devices"].append({"idcode": m[1], "name": m[2], "nodes": []})
        elif cur is not None and (m := re.match(r"^\s+Node\s+([0-9A-F]{8})\s+(.+?)\s*$", line)):
            if cur["devices"]:
                cur["devices"][-1]["nodes"].append({"id": m[1], "name": m[2]})
        elif cur is not None and line.strip() and not cur["devices"]:
            cur["error"] = line.strip()
    return {"cables": cables, "no_hardware": "No JTAG hardware available" in text}


def _classify_loaded(nodes: list[dict]) -> str | None:
    names = " ".join(n["name"].lower() for n in nodes)
    if not nodes:
        return None
    if "jtag uart" in names or "nios" in names or "risc" in names or "debug" in names:
        return "nios"
    if "virtual jtag" in names or "sld_virtual_jtag" in names:
        return "bench"
    return "other"


_board_cache: dict = {"t": 0.0, "v": None}
_board_lock = threading.Lock()


def board_check(max_age: float = 2.0) -> Check:
    with _board_lock:
        if _board_cache["v"] is not None and time.time() - _board_cache["t"] < max_age:
            return _board_cache["v"]
        c = _board_check()
        _board_cache.update(t=time.time(), v=c)
        return c


def board_check_now() -> Check:
    """Fresh board check that ignores VeriLab's own board lock (used by board jobs themselves)."""
    c = _board_check(ignore_lock=True)
    with _board_lock:
        _board_cache.update(t=time.time(), v=c)
    return c


def _board_check(ignore_lock: bool = False) -> Check:
    cid, label = "board", "DE0-Nano board"
    if MOCK_BOARD:
        from .live.mockboard import mock_board_check_detail
        return Check(cid, "board", label, "ok", mock_board_check_detail(), "Unset VERILAB_MOCK_BOARD for real runs",
                     data={"mock": True, "verilab": board_state.info()})
    if hw.BOARD_LOCK.locked() and not ignore_lock:
        prev = _board_cache["v"]
        return Check(cid, "board", label, "ok", "in use by a VeriLab job",
                     data=(prev.data if prev else {}) | {"busy": "verilab", "job": hw.current_job()})
    procs = _processes()
    own = hw.own_pids()
    holders = sorted({JTAG_PROCS[n] for n, pid in procs if n in JTAG_PROCS and pid not in own})
    gui = sorted({GUI_PROCS[n] for n, _ in procs if n in GUI_PROCS})
    jc = find_tool("jtagconfig", "quartus")
    if not jc:
        return Check(cid, "board", label, "error", "jtagconfig not found", "Install Quartus Prime Lite")
    r = run([jc, "--enum"], timeout=20)
    info = parse_jtagconfig(r.out)
    data = {"cable": None, "device": None, "loaded": None, "nodes": [], "holders": holders, "gui": gui,
            "raw": r.out.strip()[-800:], "verilab": board_state.info()}
    if r.error:
        return Check(cid, "board", label, "error", f"jtagconfig {r.error}",
                     "Restart the JTAG server: close Quartus tools, then unplug and re-plug the board", data=data)
    if info["no_hardware"] or not info["cables"]:
        return Check(cid, "board", label, "error", "USB-Blaster not detected",
                     "Plug the DE0-Nano into a USB port (the board is powered over USB); "
                     "install the USB-Blaster driver if Windows shows an unknown device", data=data)
    cable = next((c for c in info["cables"] if c["name"] == JTAG_CABLE), info["cables"][0])
    data["cable"] = cable["name"]
    if not cable["devices"]:
        err = cable["error"] or "no device in the JTAG chain"
        hint = ("Another program holds the cable: close " + ", ".join(holders)) if holders else \
            "Re-plug the USB cable (board power), then retry; if it persists, restart the JTAG server " \
            "(close all Quartus tools, or `jtagconfig --stop`)"
        return Check(cid, "board", label, "error", f"Cable found, FPGA not answering: {err}", hint, data=data)
    dev = next((d for d in cable["devices"] if d["idcode"] == EXPECTED_JTAG_ID), None)
    if dev is None:
        data["device"] = cable["devices"][0]
        return Check(cid, "board", label, "error", f"Unexpected device {cable['devices'][0]['idcode']} "
                     f"({cable['devices'][0]['name']})", "Connect the DE0-Nano (Cyclone IV E EP4CE22)", data=data)
    data.update(device=dev, nodes=dev["nodes"], loaded=_classify_loaded(dev["nodes"]))
    if holders:
        return Check(cid, "board", label, "warn", f"Connected, but in use by: {', '.join(holders)}",
                     "Close those programs before a live board run", data=data | {"busy": "other"})
    detail = f"EP4CE22 on {cable['name']}"
    if data["loaded"] == "bench":
        detail += " · bench design loaded"
    elif data["loaded"] == "nios":
        detail += " · Nios V system loaded"
    hint = "The Quartus GUI is open: keep its Programmer closed during live runs" if gui else ""
    return Check(cid, "board", label, "ok", detail, hint, data=data)


# --------------------------------------------------------------------------- summary
def _cap(name: str, own: list[Check], deps: list[tuple[str, dict]] = ()) -> dict:
    """Readiness of one capability (one header light).

    Red ("error") only when one of its OWN checks fails. When its own checks pass but a capability it
    depends on is not ready, it is "blocked" (the root cause is shown red on the other light), so one
    unplugged board does not look like two problems."""
    bad = [c for c in own if c.state == "error"]
    pending = [c for c in own if c.state in ("checking", "unknown")]
    warn = [c for c in own if c.state == "warn"]
    reasons = [f"{c.label}: {c.detail}" for c in bad + warn]
    state = "error" if bad else "checking" if pending else "warn" if warn else "ok"
    blocked_by = [(label, d) for label, d in deps if d["state"] in ("error", "blocked", "warn")]
    if state in ("ok", "warn") and blocked_by:
        state = "blocked"
        reasons += [f"Needs the {label}: " + ("; ".join(d["reasons"]) or d["state"]) for label, d in blocked_by]
    return {"name": name, "state": state, "reasons": reasons, "blocked_by": [label for label, _ in blocked_by]}


def status(include_board: bool = True) -> dict:
    with _slow_lock:
        slow = dict(_slow)
    def s(cid: str, grp: str, lbl: str) -> Check:
        return slow.get(cid) or Check(cid, grp, lbl, "unknown", "not checked yet")
    checks = _source_checks() + _tool_checks()
    checks += [s("quartus_version", "quartus", "Quartus version"), s("questa_version", "questa", "Questa version"),
               s("questa_license", "questa", "Questa licence")]
    if include_board:
        checks.append(board_check())
    by = {c.id: c for c in checks}
    source = _cap("Design project", [by["source"]])
    # mock-board mode: no Quartus / RiscFree needed for board and Nios runs (they are emulated)
    board = _cap("FPGA board run", ([] if MOCK_BOARD else [by["quartus_tools"]]) + [by["board_builds"]] + ([by["board"]] if "board" in by else []),
                 [("design project", source)])
    caps = {
        "source": source,
        "simulate": _cap("Questa simulation", [by["questa_tools"], by["questa_license"]], [("design project", source)]),
        "board": board,
        # a Nios V run executes on the FPGA: it needs the board, but an unplugged board is the board's fault
        "nios": _cap("Nios V software run", ([] if MOCK_BOARD else [by["nios_tools"]]) + [by["nios_files"]]
                     + ([by["nios_program"]] if "nios_program" in by and not MOCK_BOARD else []),
                     [("design project", source), ("board", board)]),
    }
    return {"checked_at": time.time(), "checks": [asdict(c) for c in checks], "capabilities": caps,
            "altera_root": str(ALTERA_ROOT), "cable": JTAG_CABLE, "mock_board": MOCK_BOARD}


__all__ = ["status", "board_check", "start_slow_checks", "parse_jtagconfig", "questa_license_check"]
