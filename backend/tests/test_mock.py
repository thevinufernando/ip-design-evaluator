"""Mock-board mode (VERILAB_MOCK_BOARD=1): the board and Nios V jobs of every block run without hardware through the
real runners and the bench register protocol (live/mockboard.py), give exact results with the stored timing, and
are flagged mock. The flag is switched on here for the test only."""
import time

import pytest

import verilab.main  # noqa: F401  (registers every job kind)
from verilab import config, envcheck, jobs
from verilab.jobs import manager
from verilab.live import board, fpga, mockboard, nios

A3 = [["1", "-2", "3"], ["4", "5", "-6"], ["-7", "8", "9"]]
B3 = [["9", "8", "7"], ["6", "-5", "4"], ["3", "2", "-1"]]


@pytest.fixture(autouse=True)
def mock_mode(monkeypatch):
    for mod in (config, envcheck, jobs, fpga, board, nios, mockboard):
        monkeypatch.setattr(mod, "MOCK_BOARD", True, raising=False)
    fpga.board_state.forget()
    yield
    fpga.board_state.forget()


def run(kind: str, params: dict) -> dict:
    j = manager.submit(kind, params)
    end = time.time() + 60
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.05)
    assert j.state == "done", f"{kind}: {j.state} {j.error}"
    return j.result


def test_board_check_and_capabilities_without_hardware():
    c = envcheck.board_check_now()
    assert c.state == "ok" and "mock" in c.detail
    assert envcheck.status(include_board=True)["mock_board"] is True


def test_mock_multiply_divide_matmul_on_the_board():
    r = run("board.multiply", {"design": "dad", "a": "12345", "b": "-678", "burst": True})
    assert r["mock"] and r["all_correct"] and r["product"]["value"] == str(12345 * -678)
    assert r["agrees_with_stored"] is True and r["burst"]["errors"] == 0 and r["burst"]["ii_cycles"] == float(r["stored"]["ii_cycles"])
    r = run("board.divide", {"design": "rest", "a": "-1000", "b": "7", "burst": True})
    assert r["mock"] and (r["quotient"]["value"], r["remainder"]["value"]) == ("-142", "-6") and r["agrees_with_stored"]
    r = run("board.matmul", {"design": "fd", "n": 3, "a": A3, "b": B3, "burst": True})
    assert r["mock"] and r["all_correct"] and r["c"][0] == ["6", "24", "-4"]
    assert (r["latency_cycles"], r["burst"]["ii_cycles"]) == (17, 9) and r["agrees_with_stored"]


def test_mock_nios_runs():
    r = run("nios.multiply", {"a": "0", "b": "0"})                     # a stored corner vector: its exact cycles
    assert r["mock"] and r["all_correct"] and all(x["stored_same_vector"]["equal"] for x in r["routines"])
    r = run("nios.divide", {"a": "128", "b": "0"})
    assert r["mock"] and r["routines"][0]["quotient"]["value"] == "255"
    r = run("nios.matmul", {"n": 3, "a": A3, "b": B3})
    assert r["mock"] and r["all_correct"] and r["routines"][0]["c"][0] == ["6", "24", "-4"]
