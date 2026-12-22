"""Paths and settings. The source project is read-only: nothing in this app writes below SOURCE_ROOT."""
from __future__ import annotations

import os
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[2]          # D:\Projects\ip_design_evaluator
SOURCE_ROOT = Path(os.environ.get("VERILAB_SOURCE_ROOT", r"D:\Projects\ip_design_analysis")).resolve()
RUNTIME_DIR = Path(os.environ.get("VERILAB_RUNTIME_DIR", APP_ROOT / "runtime")).resolve()
FRONTEND_DIST = APP_ROOT / "frontend" / "dist"

# Altera tool installation (Quartus, Questa, Nios V / RiscFree). QUARTUS_ROOTDIR points at ...\quartus.
_q = os.environ.get("VERILAB_ALTERA_ROOT") or (str(Path(os.environ["QUARTUS_ROOTDIR"]).parent)
                                               if os.environ.get("QUARTUS_ROOTDIR") else r"D:\Quartus_Prime_Lite")
ALTERA_ROOT = Path(_q)
JTAG_CABLE = os.environ.get("VERILAB_JTAG_CABLE", "USB-Blaster [USB-0]")
EXPECTED_JTAG_ID = "020F30DD"        # EP4CE22 (DE0-Nano) IDCODE
# Mock-board mode: board and Nios V runs are emulated (exact results, stored timing); see live/mockboard.py
MOCK_BOARD = os.environ.get("VERILAB_MOCK_BOARD", "").lower() in ("1", "true", "yes", "on")


def ensure_runtime() -> Path:
    """Create the app's own scratch folder (gitignored) for tool runs, logs and builds."""
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    return RUNTIME_DIR


def assert_writable(path: Path) -> Path:
    """Guard for every write the app makes: refuse anything inside the source project."""
    p = Path(path).resolve()
    if p == SOURCE_ROOT or SOURCE_ROOT in p.parents:
        raise PermissionError(f"refusing to write inside the read-only source project: {p}")
    return p
