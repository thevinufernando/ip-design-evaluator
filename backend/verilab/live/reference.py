"""Input checks and Python reference results: the integer divider (exact RISC-V result, also shown next to
the live runs) and the matrix multiplier (hardware not built yet). Results are labelled 'reference':
computed by Python, not by a design.

Divider semantics = the hardware's RISC-V / C rules (live/ops.py): the quotient is truncated toward zero,
the remainder has the sign of the dividend; b = 0 -> q = all ones, r = dividend; MIN / -1 -> q = MIN, r = 0.
"""
from __future__ import annotations

from ..data import source as src
from ..jobs import JobError
from .numbers import OperandError, encode, fits, fmt_bits, min_width, parse_int, value_range
from .ops import op, special_case


def _int(text: object, name: str) -> int:
    try:
        return parse_int(text, name)
    except OperandError as e:
        raise JobError(e.code, str(e)) from e


def divide(params: dict) -> dict:
    widths = src.block_def("divider")["widths"]
    a, b = _int(params.get("a"), "Dividend"), _int(params.get("b"), "Divisor")
    signed = a < 0 or b < 0 or bool(params.get("signed"))
    wn = next((x for x in widths if x >= min_width(a, signed)), None)
    wd = next((x for x in widths if x >= min_width(b, signed)), None)
    if wn is None or wd is None:
        need = max(min_width(a, signed), min_width(b, signed))
        raise JobError("too_large", f"The operands need {need} bits; the dividers go up to {widths[-1]} bits")
    wn, wd = int(params.get("wn") or wn), int(params.get("wd") or wd)
    for name, v, w in (("Dividend", a, wn), ("Divisor", b, wd)):
        if w not in widths or not fits(v, w, signed):
            lo, hi = value_range(w, signed) if w in widths else (0, 0)
            raise JobError("bad_input", f"{name} = {v:,} does not fit {w} bits {'signed' if signed else 'unsigned'}"
                           + (f" ({lo:,} … {hi:,})" if w in widths else ""))
    o = op("divider")
    res = o.golden(encode(a, wn), encode(b, wd), wn, wd, signed, signed)
    return {
        "block": "divider", "origin": "reference", "wn": wn, "wd": wd, "width": max(wn, wd), "signed": signed,
        "operands": {"a": {"value": str(a), "signed": signed, **fmt_bits(encode(a, wn), wn)},
                     "b": {"value": str(b), "signed": signed, **fmt_bits(encode(b, wd), wd)}},
        **o.describe(res, wn, wd, signed, signed),
        "special": special_case("divider", a, b, wn, signed),
        "convention": "RISC-V / C: quotient truncated toward zero, remainder with the dividend's sign; "
                      "b = 0 → q = all ones, r = dividend; MIN / −1 → q = MIN, r = 0",
    }


def matrix(params: dict) -> dict:
    sizes = src.block_def("matrix")["sizes"]
    n = int(params.get("size") or 0)
    if n not in sizes:
        raise JobError("bad_matrix", f"Matrix size {n}×{n} is not supported", f"Choose {', '.join(f'{s}×{s}' for s in sizes)}")
    ew = int(params.get("element_width") or 8)
    if ew not in (8, 16, 32):
        raise JobError("bad_matrix", f"Element width {ew} is not supported", "Choose 8, 16 or 32 bits")
    signed = bool(params.get("signed", True))
    lo, hi = value_range(ew, signed)
    cells: list[dict] = []
    mats: dict[str, list[list[int]]] = {}
    for name in ("A", "B"):
        rows = params.get(name.lower()) or params.get(name)
        if not isinstance(rows, list) or len(rows) != n or any(not isinstance(r, list) or len(r) != n for r in rows):
            raise JobError("bad_matrix", f"Matrix {name} must have {n} rows of {n} values")
        m: list[list[int]] = []
        for i, row in enumerate(rows):
            vals = []
            for j, text in enumerate(row):
                try:
                    v = parse_int(text, f"{name}[{i + 1},{j + 1}]")
                    if not fits(v, ew, signed):
                        raise OperandError(f"{name}[{i + 1},{j + 1}] = {v} is outside {lo} … {hi}")
                except OperandError as e:
                    cells.append({"matrix": name, "row": i, "col": j, "message": str(e)})
                    v = 0
                vals.append(v)
            m.append(vals)
        mats[name] = m
    if cells:
        raise JobError("bad_matrix", f"{len(cells)} cell(s) are not valid {ew}-bit {'signed' if signed else 'unsigned'} integers",
                       f"Each element must be a whole number in {lo} … {hi}", data={"cells": cells})
    A, B = mats["A"], mats["B"]
    C = [[sum(A[i][k] * B[k][j] for k in range(n)) for j in range(n)] for i in range(n)]
    acc_bits = 2 * ew + (n - 1).bit_length()          # enough for n products of 2*ew bits
    return {
        "block": "matrix", "origin": "reference", "size": n, "element_width": ew, "signed": signed,
        "accumulator_bits": acc_bits,
        "a": [[str(v) for v in r] for r in A], "b": [[str(v) for v in r] for r in B],
        "c": [[str(v) for v in r] for r in C],
        "max_result_bits": max(min_width(v, signed or v < 0) for r in C for v in r),
        "multiplications": n ** 3, "additions": n * n * (n - 1),
        "hardware": "not built yet",
    }
