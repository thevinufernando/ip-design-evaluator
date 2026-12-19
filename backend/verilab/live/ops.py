"""The arithmetic of each block, shared by the live board, simulator, Nios and reference paths.

multiplier: p = a * b                                    (WA + WB bits)
divider   : {r, q} = remainder << WN | quotient          (WD + WN bits), the bench / RTL packing.
            RISC-V / C rules (divider/README.md, common/host/bench.py golden()): the quotient is
            truncated toward zero, the remainder has the dividend's sign; b = 0 -> q = all ones,
            r = dividend (low WD bits); MIN / -1 -> q = MIN (wraps), r = 0. One SIGNED for both operands.
Widths: wa = first operand (multiplicand / dividend), wb = second (multiplier / divisor).
"""
from __future__ import annotations

import random

from .numbers import decode, encode, fmt_bits


def _val(v: int, w: int, signed: bool) -> dict:
    return {"value": str(decode(v, w, signed)), "signed": signed, **fmt_bits(v, w)}


class Op:
    block = ""
    symbol = "?"
    names = ("A", "B")
    shared_sign = False        # one SIGNED parameter for both operands (divider)

    def golden(self, ea: int, eb: int, wa: int, wb: int, sa: bool, sb: bool) -> int:
        """Expected packed result word for operand bit patterns ea, eb."""
        raise NotImplementedError

    def outputs(self, res: int, wa: int, wb: int, sa: bool, sb: bool) -> dict[str, dict]:
        raise NotImplementedError

    def result_bits(self, wa: int, wb: int) -> int:
        return wa + wb

    def rand_pair(self, rng: random.Random, wa: int, wb: int, sa: bool, sb: bool) -> tuple[int, int]:
        return rng.getrandbits(wa), rng.getrandbits(wb)

    def describe(self, res: int, wa: int, wb: int, sa: bool, sb: bool) -> dict:
        """Result dict for an API response: 'outputs' (name -> value dict) + the packed word."""
        outs = self.outputs(res, wa, wb, sa, sb)
        return {"outputs": outs, "packed": fmt_bits(res, self.result_bits(wa, wb)), **outs}


class Multiply(Op):
    block = "multiplier"
    symbol = "×"

    def golden(self, ea, eb, wa, wb, sa, sb):
        return encode(decode(ea, wa, sa) * decode(eb, wb, sb), wa + wb)

    def outputs(self, res, wa, wb, sa, sb):
        return {"product": _val(res, wa + wb, sa or sb)}


def riscv_divide(x: int, y: int, wn: int, wd: int) -> tuple[int, int]:
    """(q, r) as bit patterns of WN / WD bits for the integer values x, y (RISC-V rules)."""
    if y == 0:
        q, r = -1, x
    else:
        q = abs(x) // abs(y)
        if (x < 0) != (y < 0):
            q = -q
        r = x - q * y
    return q & ((1 << wn) - 1), r & ((1 << wd) - 1)


class Divide(Op):
    block = "divider"
    symbol = "÷"
    names = ("Dividend", "Divisor")
    shared_sign = True

    def golden(self, ea, eb, wa, wb, sa, sb):
        q, r = riscv_divide(decode(ea, wa, sa), decode(eb, wb, sb), wa, wb)
        return (r << wa) | q

    def outputs(self, res, wa, wb, sa, sb):
        q, r = res & ((1 << wa) - 1), (res >> wa) & ((1 << wb) - 1)
        return {"quotient": _val(q, wa, sa), "remainder": _val(r, wb, sa)}

    def rand_pair(self, rng, wa, wb, sa, sb):
        """As common/host/bench.py rand_pair(): uniform operands nearly always give q = 0 or 1, so each
        operand is, with probability 1/2, shortened to a random bit length (and given a random sign)."""
        def operand(w: int, signed: bool) -> int:
            v = rng.getrandbits(w)
            if rng.getrandbits(1):
                v >>= w - rng.randint(1, w)
                if signed and rng.getrandbits(1):
                    v = -v
            return v & ((1 << w) - 1)
        return operand(wa, sa), operand(wb, sb)


OPS: dict[str, Op] = {"multiplier": Multiply(), "divider": Divide()}


def op(block: str) -> Op:
    try:
        return OPS[block]
    except KeyError:
        from ..jobs import JobError
        raise JobError("bad_input", f"Block '{block}' has no live runs") from None


def special_case(block: str, a: int, b: int, wa: int, sa: bool) -> str | None:
    """Short note for the RISC-V special cases of the divider (shown with the result)."""
    if block != "divider":
        return None
    if b == 0:
        return "division by zero: RISC-V result q = all ones, r = dividend"
    if sa and b == -1 and a == -(1 << (wa - 1)):
        return "overflow MIN / −1: RISC-V result q = MIN, r = 0"
    return None
