"""FPGA access for live board runs: programming (quartus_pgm) and the Virtual-JTAG register link.

The link speaks the line protocol of the source project's common/host/jtag_server.tcl (run by
quartus_stp, referenced by path). Unlike the source's FpgaLink, its log goes to runtime/ and the
quartus_stp process is registered as VeriLab's own (so the environment check does not report it
as 'cable in use').

A link stays open between runs that use the same bitstream (saves the ~3-5 s quartus_stp start);
it is closed before programming, before Nios V jobs and after an idle period.
"""
from __future__ import annotations

import importlib.util
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Callable

from .. import hw
from ..config import JTAG_CABLE, RUNTIME_DIR, SOURCE_ROOT, assert_writable
from ..config import MOCK_BOARD
from ..tools import NO_WINDOW, find_tool, tool_env

JTAG_SERVER_TCL = SOURCE_ROOT / "common" / "host" / "jtag_server.tcl"
IDLE_CLOSE_S = 300

# Register map of common/rtl/bench/bench_pkg.sv, read from the design project's host copy
# (common/host/bench_regs.py) so VeriLab follows changes made there. Defaults = the map of bench v2.
_DEFAULTS = dict(
    BENCH_MAGIC=0xBE7C0001, BRIDGE_MAGIC=0x7A610001, MIN_BENCH_VERSION=2,
    DUT_CODES={0x01: "multiplier", 0x02: "divider", 0x03: "matmul"},
    A_ID=0x0, A_DUT_INFO=0x1, A_CLK_HZ=0x2, A_CAPS=0x3, A_CTRL=0x4, A_STATUS=0x5, A_BURST_N=0x6,
    A_LAT_CYC=0x8, A_BURST_CYC=0x9, A_FIRST_LAT=0xA, A_STALL_CYC=0xB, A_SCRATCH=0xD, A_DUT_INFO2=0xE,
    A_OP_A=0x10, A_RESULT=0x18, OPRAM_BASE=0x1000, RESRAM_BASE=0x2000,
    CTRL_SINGLE=0x1, CTRL_BURST=0x2, CTRL_CLEAR=0x4, CTRL_DUT_RESET=0x8,
    ST_BUSY=0x01, ST_DONE=0x02, ST_TIMEOUT=0x04, ST_BURST=0x08, ST_SPURIOUS=0x10,
)
BENCH_REGS_PY = SOURCE_ROOT / "common" / "host" / "bench_regs.py"


def _load_regs() -> tuple[dict, str]:
    try:
        spec = importlib.util.spec_from_file_location("verilab_src_bench_regs", BENCH_REGS_PY)
        mod = importlib.util.module_from_spec(spec)
        sys.dont_write_bytecode = True
        spec.loader.exec_module(mod)
        return {k: getattr(mod, k, v) for k, v in _DEFAULTS.items()}, "design project (common/host/bench_regs.py)"
    except Exception:  # noqa: BLE001 - fall back to the v2 map; the DUT check still guards every run
        return dict(_DEFAULTS), "built-in default (bench v2)"


REGS, REGS_SOURCE = _load_regs()
globals().update(REGS)


class FpgaError(Exception):
    def __init__(self, code: str, message: str, hint: str = ""):
        super().__init__(message)
        self.code, self.message, self.hint = code, message, hint


# --------------------------------------------------------------------------- programming
def program_cmd(sof: Path) -> list[str]:
    pgm = find_tool("quartus_pgm", "quartus")
    if not pgm:
        raise FpgaError("tool_missing", "quartus_pgm not found", "Install Quartus Prime Lite (Programmer)")
    return [str(pgm), "-c", JTAG_CABLE, "-m", "JTAG", "-o", f"p;{sof}"]


def explain_program_failure(out: str) -> FpgaError:
    low = out.lower()
    if "no jtag hardware" in low or ("can't find" in low and "hardware" in low):
        return FpgaError("no_cable", "USB-Blaster not found while programming", "Plug the DE0-Nano in and retry")
    if "jtag chain" in low or "unable to scan" in low or "device chain" in low:
        return FpgaError("chain_broken", "The FPGA did not answer on the JTAG chain",
                         "Re-plug the USB cable; close other tools using the cable (Programmer, Signal Tap)")
    if "in use" in low or "busy" in low or "locked" in low:
        return FpgaError("cable_busy", "The USB-Blaster is in use by another program",
                         "Close the Quartus Programmer / Signal Tap / System Console and retry")
    tail = " ".join(ln.strip() for ln in out.strip().splitlines()[-3:])
    return FpgaError("program_failed", f"Programming failed: {tail[-300:]}", "See the job log for the full Programmer output")


# --------------------------------------------------------------------------- link
class JtagLink:
    """Word-addressed read/write access to bench_core through the Virtual-JTAG bridge."""

    def __init__(self, timeout: float = 60.0, poll: Callable[[], None] | None = None):
        """poll() is called while waiting for quartus_stp; it may raise to abort (job cancel)."""
        stp = find_tool("quartus_stp", "quartus")
        if not stp:
            raise FpgaError("tool_missing", "quartus_stp not found", "Install Quartus Prime Lite")
        if not JTAG_SERVER_TCL.exists():
            raise FpgaError("source_missing", f"{JTAG_SERVER_TCL} not found", "Check VERILAB_SOURCE_ROOT")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        logdir = assert_writable(RUNTIME_DIR / "logs")
        logdir.mkdir(parents=True, exist_ok=True)
        self.log_path = logdir / "jtag_server.log"
        self._log = open(self.log_path, "w", encoding="utf-8")
        self.proc = subprocess.Popen([str(stp), "-t", str(JTAG_SERVER_TCL), str(port), "USB-Blaster*", "0"],
                                     stdout=self._log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                     cwd=logdir, env=tool_env(), creationflags=NO_WINDOW)
        hw.register_pid(self.proc.pid)
        self.sock: socket.socket | None = None
        t_end = time.time() + timeout
        while time.time() < t_end:
            if poll:
                try:
                    poll()
                except BaseException:
                    self.close()
                    raise
            if self.proc.poll() is not None:
                self.close()
                raise FpgaError("link_failed", f"The JTAG server (quartus_stp) exited during start-up: {self.log_tail()}",
                                f"Is the board connected? Details in {self.log_path}")
            try:
                self.sock = socket.create_connection(("127.0.0.1", port), timeout=1.0)
                break
            except OSError:
                time.sleep(0.25)
        if self.sock is None:
            self.close()
            raise FpgaError("link_failed", "Could not connect to the JTAG server", "Retry; re-plug the board if it persists")
        self.sock.settimeout(30.0)
        self._rx = self.sock.makefile("r", encoding="ascii", newline="\n")
        ready = self._reply()
        if not ready.startswith("READY"):
            self.close()
            raise FpgaError("link_failed", f"JTAG server: {ready}",
                            "Check the board connection (environment panel) and retry")
        self.target = ready[len("READY "):]
        self.last_used = time.time()

    def log_tail(self, n: int = 3) -> str:
        """Last meaningful lines of quartus_stp's output (why it stopped)."""
        try:
            lines = [ln.strip() for ln in self.log_path.read_text(encoding="utf-8", errors="replace").splitlines()
                     if ln.strip() and not ln.strip().startswith("Info: ")]
            return " | ".join(lines[-n:])[:400] or "no output"
        except OSError:
            return "no log"

    def _reply(self) -> str:
        try:
            line = self._rx.readline()
        except (OSError, TimeoutError) as e:
            raise FpgaError("link_timeout", f"No reply from the JTAG server ({e})", "Re-plug the board and retry") from e
        if not line:
            raise FpgaError("link_closed", "The JTAG server closed the connection", "Re-plug the board and retry")
        if not line.startswith("@@"):
            raise FpgaError("link_protocol", f"Unexpected reply {line!r}")
        return line[2:].strip()

    def _cmd(self, line: str) -> list[str]:
        assert self.sock is not None
        self.last_used = time.time()
        try:
            self.sock.sendall((line + "\n").encode("ascii"))
        except OSError as e:
            raise FpgaError("link_closed", f"JTAG link lost ({e})", "Re-plug the board and retry") from e
        rep = self._reply()
        if not rep.startswith("OK"):
            raise FpgaError("link_error", f"JTAG command failed: {rep}", "The design in the FPGA may not be a bench build")
        return rep.split()[1:]

    def alive(self) -> bool:
        return self.sock is not None and self.proc.poll() is None

    def bridge_id(self) -> int:
        return int(self._cmd("ID")[0], 16)

    def write(self, addr: int, *words: int) -> None:
        for i in range(0, len(words), 512):
            chunk = words[i:i + 512]
            self._cmd(f"W {addr + i:x} " + " ".join(f"{w & 0xFFFFFFFF:x}" for w in chunk))

    def read(self, addr: int) -> int:
        return self.read_burst(addr, 1)[0]

    def read_burst(self, addr: int, n: int) -> list[int]:
        out: list[int] = []
        for i in range(0, n, 512):
            k = min(512, n - i)
            out += [int(x, 16) for x in self._cmd(f"R {addr + i:x} {k:x}")]
        return out

    def close(self) -> None:
        if self.sock is not None:
            try:
                self.sock.sendall(b"Q\n")
            except OSError:
                pass
            self.sock.close()
            self.sock = None
        if self.proc.poll() is None:
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/PID", str(self.proc.pid), "/T", "/F"], capture_output=True,
                               creationflags=NO_WINDOW)
        hw.unregister_pid(self.proc.pid)
        if not self._log.closed:
            self._log.close()


# --------------------------------------------------------------------------- what is in the FPGA
class BoardState:
    """The bitstream VeriLab last programmed and the open link (if any). Used under hw.BOARD_LOCK."""

    def __init__(self) -> None:
        self.sof: str | None = None          # path of the .sof VeriLab programmed
        self.sof_mtime: int | None = None
        self.programmed_at: float | None = None
        self.link: JtagLink | None = None
        self._lock = threading.Lock()
        threading.Thread(target=self._idle_closer, daemon=True, name="verilab-link-idle").start()

    def loaded(self, sof: Path) -> bool:
        try:
            return self.sof == str(sof) and self.sof_mtime == sof.stat().st_mtime_ns
        except OSError:
            return False

    def mark_programmed(self, sof: Path | None) -> None:
        self.sof = str(sof) if sof else None
        self.sof_mtime = sof.stat().st_mtime_ns if sof else None
        self.programmed_at = time.time() if sof else None

    def forget(self) -> None:
        """Unknown FPGA contents (e.g. another tool programmed it, or a link failure)."""
        self.close_link()
        self.mark_programmed(None)

    def get_link(self, poll: Callable[[], None] | None = None) -> tuple[JtagLink, bool]:
        """(link, reused)"""
        with self._lock:
            if self.link and self.link.alive():
                return self.link, True
            self.link = None
        if MOCK_BOARD:
            from .mockboard import MockBench
            link = MockBench()
        else:
            link = JtagLink(poll=poll)
        with self._lock:
            self.link = link
        return link, False

    def close_link(self) -> None:
        with self._lock:
            link, self.link = self.link, None
        if link:
            link.close()

    def _idle_closer(self) -> None:
        while True:
            time.sleep(30)
            link = self.link
            if link and time.time() - link.last_used > IDLE_CLOSE_S and hw.BOARD_LOCK.acquire(blocking=False):
                try:
                    self.close_link()
                finally:
                    hw.BOARD_LOCK.release()

    def info(self) -> dict:
        return {"sof": self.sof, "programmed_at": self.programmed_at, "link_open": bool(self.link and self.link.alive())}


board_state = BoardState()
