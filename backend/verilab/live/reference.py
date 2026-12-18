"""Input checks and Python reference results for the blocks whose hardware is not built yet
(integer divider, matrix multiplier). Results are labelled 'reference': computed by Python, not by a design.

Divider semantics follow the usual hardware/C convention: the quotient is truncated toward zero and
the remainder has the sign of the dividend (a = q*b + r, |r| < |b|), not Python's floor division.
"""
from __future__ import annotations

from ..data import source as src
from ..jobs import JobError
from .numbers import OperandError, encode, fits, fmt_bits, min_width, parse_int, value_range


def _int(text: object, name: str) -> int:
    try:
        return parse_int(text, name)
    except OperandError as e:
        raise JobError(e.code, str(e)) from e


def divide(params: dict) -> dict:
    widths = src.block_def("divider")["widths"]
    a, b = _int(params.get("a"), "Dividend"), _int(params.get("b"), "Divisor")
    if b == 0:
        raise JobError("divide_by_zero", "The divisor is 0: the quotient is undefined",
                       "Hardware dividers flag this case instead of producing a result; enter a non-zero divisor")
    signed = a < 0 or b < 0 or bool(params.get("signed"))
    q = abs(a) // abs(b) * (1 if (a < 0) == (b < 0) else -1)
    r = a - q * b
    # the quotient must fit too: -2^(w-1) / -1 = 2^(w-1) needs the next width
    need = max(min_width(a, signed), min_width(b, signed), min_width(q, signed))
    w = next((x for x in widths if x >= need), None)
    if w is None:
        raise JobError("too_large", f"The operands need {need} bits; the divider is planned up to {widths[-1]} bits")
    return {
        "block": "divider", "origin": "reference", "width": w, "signed": signed,
        "operands": {"a": {"value": str(a), "signed": signed, **fmt_bits(encode(a, w), w)},
                     "b": {"value": str(b), "signed": signed, **fmt_bits(encode(b, w), w)}},
        "quotient": {"value": str(q), "signed": signed, **fmt_bits(encode(q, w), w)},
        "remainder": {"value": str(r), "signed": signed, **fmt_bits(encode(r, w), w)},
        "convention": "quotient truncated toward zero; remainder has the sign of the dividend",
        "hardware": "not built yet",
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
