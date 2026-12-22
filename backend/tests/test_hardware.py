"""End-to-end live runs on the real tools: the DE0-Nano (board + Nios V) and Questa, for every block.
Each run goes through the job engine exactly as the UI submits it, and is checked against Python's exact
result and, where one exists, the stored measurement of the same configuration.

    $env:VERILAB_HW_TESTS = "1"; .venv\\Scripts\\python -m pytest tests/test_hardware.py -v

Needs: the board on the USB-Blaster (not held by another program), Questa with its licence, RiscFree.
About 3-4 minutes (bitstream programming dominates; the first Nios run of a block builds its program).
"""
import os
import time

import pytest

import verilab.main  # noqa: F401  (registers every job kind, as the running app does)
from verilab import envcheck
from verilab.jobs import manager

pytestmark = pytest.mark.skipif(not os.environ.get("VERILAB_HW_TESTS"), reason="needs the DE0-Nano, Questa and RiscFree (set VERILAB_HW_TESTS=1)")

A3 = [["1", "-2", "3"], ["4", "5", "-6"], ["-7", "8", "9"]]
B3 = [["9", "8", "7"], ["6", "-5", "4"], ["3", "2", "-1"]]
C3 = [["6", "24", "-4"], ["48", "-5", "54"], ["12", "-78", "-26"]]


def run(kind: str, params: dict, timeout: float = 300) -> dict:
    j = manager.submit(kind, params)
    end = time.time() + timeout
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.2)
    assert j.state == "done", f"{kind} {params}: {j.state} {j.error}"
    return j.result


def test_board_is_connected():
    c = envcheck.board_check_now()
    assert c.state == "ok", f"{c.detail} - {c.hint}"


# --------------------------------------------------------------------------- FPGA board
@pytest.mark.parametrize("design,a,b,force", [
    ("dad", "12345", "-678", True),              # Dadda tree, signed 16-bit build, programmed from scratch
    ("v2", "200", "3", False),                   # sequential multiplier (latency = stored cycles)
    ("arr", "-128", "-128", False),
])
def test_board_multiply(design, a, b, force):
    r = run("board.multiply", {"design": design, "a": a, "b": b, "burst": True, "force_program": force})
    assert r["all_correct"] and r["product"]["value"] == str(int(a) * int(b))
    assert r["burst"]["errors"] == 0 and r["burst"]["checked"] == 256
    assert r["agrees_with_stored"] is True


@pytest.mark.parametrize("design,a,b,q,rem", [
    ("rest", "-1000", "7", "-142", "-6"),
    ("p1", "1000", "0", None, "1000"),            # divide by zero: q = all ones, r = dividend
    ("nrst", "-128", "-1", "-128", "0"),           # MIN / -1 on the smallest signed build that holds it
    ("nrt", "123456789", "1234", "100046", "25"),  # Newton-Raphson: data-dependent latency, no stored comparison
])
def test_board_divide(design, a, b, q, rem):
    r = run("board.divide", {"design": design, "a": a, "b": b, "burst": True})
    assert r["all_correct"] and r["burst"]["errors"] == 0
    assert r["remainder"]["value"] == rem and (q is None or r["quotient"]["value"] == q)
    assert r["agrees_with_stored"] is (None if design == "nrt" else True)


@pytest.mark.parametrize("design,n,a,b,width", [
    ("sa", 3, A3, B3, None),
    ("fd", 3, A3, B3, None),
    ("fd", 7, [[str(1000 * i - 7 * j) for j in range(7)] for i in range(7)], [[str(-31 * i + 5 * j) for j in range(7)] for i in range(7)], 16),
])
def test_board_matmul(design, n, a, b, width):
    r = run("board.matmul", {"design": design, "n": n, "a": a, "b": b, "burst": True, **({"width": width} if width else {})})
    assert r["all_correct"] and not r["wrong"] and r["burst"]["errors"] == 0
    assert r["c"] == r["expected"]["c"] and r["agrees_with_stored"] is True
    if n == 3:
        assert r["c"] == C3


# --------------------------------------------------------------------------- Questa
def test_sim_multiply():
    r = run("sim.multiply", {"design": "r4", "a": "12345", "b": "-678"})
    assert r["match"] and r["product"]["value"] == str(12345 * -678) and r["cycles_ok"]


@pytest.mark.parametrize("design", ["ct", "nrst", "r4", "p2", "gss"])
def test_sim_divide(design):
    r = run("sim.divide", {"design": design, "a": "-1000", "b": "7"})
    assert r["match"] and (r["quotient"]["value"], r["remainder"]["value"]) == ("-142", "-6")
    assert r["cycles_ok"] in (True, None)


@pytest.mark.parametrize("design,n,width", [("sa", 3, None), ("fd", 3, None), ("fd_p4", 7, 16)])
def test_sim_matmul(design, n, width):
    a = A3 if n == 3 else [[str(i - j) for j in range(7)] for i in range(7)]
    b = B3 if n == 3 else [[str(i * j) for j in range(7)] for i in range(7)]
    r = run("sim.matmul", {"design": design, "n": n, "a": a, "b": b, **({"width": width} if width else {})})
    assert r["match"] and r["c"] == r["expected"]["c"] and r["cycles_ok"] is True


# --------------------------------------------------------------------------- Nios V
def test_nios_divide_matches_stored_vector():
    r = run("nios.divide", {"a": "128", "b": "0"})                    # stored corner vector of sd_u8 / c_u8
    assert r["all_correct"] and r["program"]["identical_to_baseline"] is True
    assert all(x["stored_same_vector"]["equal"] for x in r["routines"])
    assert (r["routines"][0]["quotient"]["value"], r["routines"][0]["remainder"]["value"]) == ("255", "128")


def test_nios_matmul():
    r = run("nios.matmul", {"n": 3, "a": A3, "b": B3})
    assert r["all_correct"] and r["program"]["identical_to_baseline"] is True
    assert all(x["c"] == C3 and x["within_stored_range"] for x in r["routines"])


# --------------------------------------------------------------------------- robustness
def test_repeated_run_reuses_bitstream_and_link():
    run("board.multiply", {"design": "dad", "a": "3", "b": "5", "burst": False})
    r = run("board.multiply", {"design": "dad", "a": "7", "b": "9", "burst": False})          # same unsigned 8x8 build
    assert r["product"]["value"] == "63" and r["timing"]["programmed"] is False and r["timing"]["link_reused"] is True


def test_cancel_a_running_board_job_then_recover():
    j = manager.submit("board.matmul", {"design": "sa", "n": 5, "a": [["1"] * 5] * 5, "b": [["2"] * 5] * 5, "burst": True, "force_program": True})
    end = time.time() + 60
    while j.state == "queued" and time.time() < end:
        time.sleep(0.05)
    time.sleep(0.5)                                     # inside 'program FPGA'
    manager.cancel(j.id)
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.1)
    assert j.state == "cancelled"
    r = run("board.matmul", {"design": "sa", "n": 5, "a": [["1"] * 5] * 5, "b": [["2"] * 5] * 5, "burst": False})
    assert r["all_correct"] and r["c"][0][0] == "10"
