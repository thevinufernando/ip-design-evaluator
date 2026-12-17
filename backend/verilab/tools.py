"""Location and environment of the Altera command-line tools, and a safe subprocess runner."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

from .config import ALTERA_ROOT

EXE = ".exe" if sys.platform == "win32" else ""
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

QUARTUS_BIN = ALTERA_ROOT / "quartus" / "bin64"
QUESTA_BIN = ALTERA_ROOT / "questa_fse" / "win64"
NIOSV_BIN = ALTERA_ROOT / "niosv" / "bin"
RISCV_BIN = ALTERA_ROOT / "riscfree" / "toolchain" / "riscv32-unknown-elf" / "bin"
BUILD_TOOLS = [ALTERA_ROOT / "riscfree" / "build_tools" / "bin", ALTERA_ROOT / "riscfree" / "build_tools" / "cmake" / "bin"]
GDB_SERVER = ALTERA_ROOT / "riscfree" / "debugger" / "gdbserver-riscv"

TOOL_DIRS = {
    "quartus": [QUARTUS_BIN, ALTERA_ROOT / "quartus" / "sopc_builder" / "bin"],
    "questa": [QUESTA_BIN],
    "niosv": [NIOSV_BIN, RISCV_BIN, *BUILD_TOOLS, GDB_SERVER, ALTERA_ROOT / "riscfree" / "RiscFree",
              ALTERA_ROOT / "syscon" / "bin", ALTERA_ROOT / "qsys" / "bin"],
}


def find_tool(name: str, group: str) -> Path | None:
    for d in TOOL_DIRS[group]:
        cand = d / f"{name}{EXE}"
        if cand.exists():
            return cand
    found = shutil.which(name)
    return Path(found) if found else None


def _registry_env(name: str) -> str | None:
    if sys.platform != "win32":
        return None
    import winreg
    for hive, key in ((winreg.HKEY_CURRENT_USER, r"Environment"),
                      (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment")):
        try:
            with winreg.OpenKey(hive, key) as k:
                val, _ = winreg.QueryValueEx(k, name)
                if val:
                    return str(val)
        except OSError:
            continue
    return None


def license_env() -> dict[str, str]:
    """Questa licence variables from this process or, if the server was started before they were
    set, from the user/machine environment in the registry."""
    out = {}
    for name in ("SALT_LICENSE_SERVER", "LM_LICENSE_FILE"):
        val = os.environ.get(name) or _registry_env(name)
        if val:
            out[name] = val
    return out


def tool_env() -> dict[str, str]:
    env = os.environ.copy()
    dirs = [d for g in TOOL_DIRS.values() for d in g if d.exists()]
    env["PATH"] = os.pathsep.join([str(d) for d in dirs] + [env.get("PATH", "")])
    env["QUARTUS_ROOTDIR"] = str(ALTERA_ROOT / "quartus")
    env["SOPC_KIT_NIOS2"] = str(ALTERA_ROOT / "nios2eds")
    env.update(license_env())
    return env


@dataclass
class RunResult:
    code: int | None
    out: str
    timed_out: bool = False
    error: str | None = None


def run(cmd: list[str | Path], timeout: float = 30, cwd: Path | None = None) -> RunResult:
    """Run a tool without a console window; never raises for tool failures."""
    try:
        p = subprocess.run([str(c) for c in cmd], cwd=cwd, env=tool_env(), capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout, creationflags=NO_WINDOW)
        return RunResult(p.returncode, (p.stdout or "") + (p.stderr or ""))
    except subprocess.TimeoutExpired as e:
        out = e.stdout.decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
        return RunResult(None, out, timed_out=True, error=f"timed out after {timeout:.0f} s")
    except OSError as e:
        return RunResult(None, "", error=str(e))
