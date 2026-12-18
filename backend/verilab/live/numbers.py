"""Integer operands as the hardware sees them: parsing, range checks, two's-complement coding."""
from __future__ import annotations

import re

MAX_BITS = 128
_DEC = re.compile(r"^[+-]?\d+$")
_HEX = re.compile(r"^[+-]?0x[0-9a-f]+$")
_BIN = re.compile(r"^[+-]?0b[01]+$")


class OperandError(ValueError):
    code = "bad_input"


class OperandTooLarge(OperandError):
    code = "too_large"


MAX_CHARS = 140   # a 128-bit value has at most 39 decimal digits; anything this long is a typo


def parse_int(text: object, name: str = "operand") -> int:
    """Decimal (or 0x.. / 0b..) integer; spaces, '_' and ',' are ignored."""
    if isinstance(text, bool):
        raise OperandError(f"{name}: not a number")
    if isinstance(text, int):
        return text
    s = re.sub(r"[\s_,]", "", str(text or "")).lower()
    if not s:
        raise OperandError(f"{name} is empty")
    if len(s) > MAX_CHARS:
        raise OperandTooLarge(f"{name} has {len(s)} characters: far beyond 128 bits")
    if _DEC.match(s) or _HEX.match(s) or _BIN.match(s):
        sign = -1 if s.startswith("-") else 1
        return sign * int(s.lstrip("+-"), 0) if not _DEC.match(s) else int(s, 10)
    raise OperandError(f"{name}: '{text}' is not an integer (use decimal digits, optionally with a minus sign)")


def value_range(width: int, signed: bool) -> tuple[int, int]:
    return (-(1 << (width - 1)), (1 << (width - 1)) - 1) if signed else (0, (1 << width) - 1)


def fits(v: int, width: int, signed: bool) -> bool:
    lo, hi = value_range(width, signed)
    return lo <= v <= hi


def min_width(v: int, signed: bool) -> int:
    """Smallest width that holds v (signed: two's complement)."""
    if signed:
        return max(1, (v.bit_length() if v >= 0 else (-v - 1).bit_length()) + 1)
    if v < 0:
        raise OperandError("a negative value needs a signed operand")
    return max(1, v.bit_length())


def encode(v: int, width: int) -> int:
    """Bit pattern of v in `width` bits (two's complement for negatives)."""
    return v & ((1 << width) - 1)


def decode(bits: int, width: int, signed: bool) -> int:
    bits &= (1 << width) - 1
    return bits - (1 << width) if signed and bits >> (width - 1) else bits


def fmt_bits(bits: int, width: int) -> dict:
    return {"hex": f"0x{bits:0{(width + 3) // 4}X}", "bin": f"{bits:0{width}b}", "width": width}
