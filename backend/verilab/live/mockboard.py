"""Mock-board mode (VERILAB_MOCK_BOARD=1): develop and demonstrate VeriLab without the DE0-Nano.

Nothing is programmed and no JTAG server is started. `MockBench` answers the bench register protocol of
common/rtl/bench (the same map, fpga.REGS) for the build VeriLab "loaded": DUT description from the build's
name and board.json, results = the exact (Python) result of the block, latency / interval = the STORED board
measurement of that build (board.json EXPECT_L / EXPECT_II, or a stored latency at the same width, as a fallback).
The Nios V runs are emulated the same way (exact results, the stored cycle counts of the routine).
Every result of a mocked job carries `mock: true` and the UI shows it as MOCK, never as LIVE.
"""
from __future__ import annotations

import math
import time

from ..config import MOCK_BOARD
from ..data import source as src
from . import fpga as F
from .numbers import decode

__all__ = ["MOCK_BOARD", "MockBench", "mock_board_check_detail"]


def mock_board_check_detail() -> str:
    return "mock board (VERILAB_MOCK_BOARD=1): runs are emulated with stored timing, no FPGA is used"


def _build_for_sof(sof: str | None) -> tuple[str, dict] | None:
    if not sof:
        return None
    for b in src.registry()["blocks"]:
        if not b.get("projects"):
            continue
        for x in src.builds(b["id"]):
            if x["sof"] and sof.replace("\\", "/").endswith(x["sof"]):
                return b["id"], x
    return None


class MockBench:
    """Drop-in for fpga.JtagLink: bridge_id / read / read_burst / write / alive / close."""

    target = "mock bench (no FPGA)"

    def __init__(self) -> None:
        self.last_used = time.time()
        self.regs: dict[int, int] = {}
        self.mem: dict[int, int] = {}

    # ---------------------------------------------------------------- the loaded build
    def _dut(self) -> dict:
        found = _build_for_sof(F.board_state.sof)
        if found is None:
            raise F.FpgaError("wrong_design", "mock board: no bench bitstream is 'loaded'", "Run again (it programs first)")
        block, b = found
        stored = next((r for r in src.board_results(block) if r["name"] == b["name"]), None)
        p = b["params"]
        lat = (stored or {}).get("latency_cycles") or p.get("EXPECT_L") or 1
        ii = (stored or {}).get("ii_cycles") or p.get("EXPECT_II") or lat
        code = src.block_def(block).get("dut_code", 1)
        if block == "matrix":
            n, w = b["n"], b["wa"]
            res_bits = n * (2 * w + (n - 1).bit_length())
            param = n
        else:
            res_bits = b["wa"] + b["wb"]
            param = int(lat)
        return {"block": block, "build": b, "code": code, "lat": int(lat), "ii": float(ii), "param": param,
                "res_words": math.ceil(res_bits / 32)}

    # ---------------------------------------------------------------- bench registers
    def alive(self) -> bool:
        return True

    def bridge_id(self) -> int:
        return F.BRIDGE_MAGIC

    def close(self) -> None:
        pass

    def read(self, addr: int) -> int:
        return self.read_burst(addr, 1)[0]

    def read_burst(self, addr: int, n: int) -> list[int]:
        self.last_used = time.time()
        d = self._dut()
        b = d["build"]
        fixed = {
            F.A_ID: F.BENCH_MAGIC,
            F.A_DUT_INFO: (d["code"] << 24) | (int(b["a_signed"]) << 15) | b["wa"],
            F.A_DUT_INFO2: (d["param"] << 16) | (int(b["b_signed"]) << 15) | b["wb"],
            F.A_CLK_HZ: 50_000_000,
            F.A_CAPS: (8 << 24) | (d["res_words"] << 16) | (4 << 8) | max(2, F.MIN_BENCH_VERSION),
        }
        out = []
        for a in range(addr, addr + n):
            out.append(fixed[a] if a in fixed else self.regs.get(a, self.mem.get(a, 0)))
        return out

    def write(self, addr: int, *words: int) -> None:
        self.last_used = time.time()
        for i, w in enumerate(words):
            a = addr + i
            if a >= F.OPRAM_BASE:
                self.mem[a] = w & 0xFFFFFFFF
            else:
                self.regs[a] = w & 0xFFFFFFFF
        if addr == F.A_CTRL and words:
            self._control(words[0])

    # ---------------------------------------------------------------- operations
    def _control(self, ctrl: int) -> None:
        d = self._dut()
        if ctrl & F.CTRL_CLEAR:
            for r in (F.A_STATUS, F.A_LAT_CYC, F.A_BURST_CYC, F.A_FIRST_LAT, F.A_STALL_CYC):
                self.regs[r] = 0
        if ctrl & F.CTRL_SINGLE:
            a = sum(self.regs.get(F.A_OP_A + i, 0) << (32 * i) for i in range(4))
            bb = sum(self.regs.get(F.A_OP_A + 4 + i, 0) << (32 * i) for i in range(4))
            res = self._compute(d, [(a, bb)])[0]
            for i in range(d["res_words"]):
                self.regs[F.A_RESULT + i] = (res >> (32 * i)) & 0xFFFFFFFF
            self.regs[F.A_LAT_CYC] = d["lat"]
            self.regs[F.A_STATUS] = F.ST_DONE
        if ctrl & F.CTRL_BURST:
            n = self.regs.get(F.A_BURST_N, 0)
            vec = []
            for i in range(n):
                base = F.OPRAM_BASE + 8 * i
                vec.append((sum(self.mem.get(base + k, 0) << (32 * k) for k in range(4)),
                            sum(self.mem.get(base + 4 + k, 0) << (32 * k) for k in range(4))))
            res = self._compute(d, vec)
            for i, r in enumerate(res):
                for k in range(d["res_words"]):
                    self.mem[F.RESRAM_BASE + 8 * i + k] = (r >> (32 * k)) & 0xFFFFFFFF
            # back-to-back timing from the stored latency and interval
            ops = n // d["build"]["n"] if d["block"] == "matrix" else n
            ii = d["ii"]
            stall = int((ii - d["build"]["n"]) * (ops - 1)) if d["block"] == "matrix" and ii > d["build"]["n"] else 0
            self.regs[F.A_BURST_CYC] = int(round(d["lat"] + 1 + (ops - 1) * ii))
            self.regs[F.A_FIRST_LAT] = d["lat"]
            self.regs[F.A_STALL_CYC] = stall
            self.regs[F.A_STATUS] = F.ST_DONE | F.ST_BURST

    def _compute(self, d: dict, vec: list[tuple[int, int]]) -> list[int]:
        b = d["build"]
        if d["block"] == "matrix":
            from . import matrix as M
            n, w, sg = b["n"], b["wa"], b["a_signed"]
            cw = 2 * w + M.clog2(n)
            out: list[int] = []
            for m in range(len(vec) // n):
                sl = vec[m * n:(m + 1) * n]
                a = [[decode((sl[k][0] >> (i * w)) & ((1 << w) - 1), w, sg) for k in range(n)] for i in range(n)]
                bm = [[decode((sl[k][1] >> (j * w)) & ((1 << w) - 1), w, sg) for j in range(n)] for k in range(n)]
                out += M.golden_rows(M.product(a, bm), cw)
            return out
        from .ops import op
        o = op(d["block"])
        wa, wb, sa, sb = b["wa"], b["wb"], b["a_signed"], b["b_signed"]
        return [o.golden(x & ((1 << wa) - 1), y & ((1 << wb) - 1), wa, wb, sa, sb) for x, y in vec]
