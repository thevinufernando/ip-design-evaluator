"""Divider block (Step 13): registry mapping of the stored results, verification totals from
divider/analysis/ANALYSIS_REPORT.md §4, and the live plans (board / Questa / Nios) with the RISC-V rules."""
import random

import pytest

from verilab.data import source as src
from verilab.jobs import JobError
from verilab.live import board, nios, ops, sim


def test_every_stored_divider_row_maps_to_a_design():
    assert {r["design"] for r in src.board_results("divider")} >= {"ct", "cf", "rest", "nrst", "p1", "nrt", "gss"}
    assert all(r["design"] for r in src.board_results("divider"))
    assert all(b["design"] for b in src.builds("divider"))
    names = {b["name"]: b["design"] for b in src.builds("divider")}
    assert names["div_32x32_uu_arch0"] == "cf" and names["div_32x32_uu"] == "ct"      # suffix rule wins
    assert names["pipe_16x16_uu_k4"] == "p4" and names["probe_32x32_uu_arch0"] == "cf"
    summary = {r["design"] for r in src.summary("divider")}
    assert summary == {d["key"] for d in src.designs("divider")}


def test_divider_verification_totals():
    t = src.verification("divider")["totals"]
    assert (t["sim_configs"], t["sim_vectors"], t["sim_errors"]) == (371, 3_224_315, 0)
    assert (t["board_configs"], t["board_errors"], t["delay_probes"]) == (60, 0, 8)
    assert (t["sw_routines"], t["sw_vectors"], t["sw_errors"]) == (20, 1280, 0)


@pytest.mark.parametrize("a,b,wn,wd,signed,q,r", [
    (-1000, 7, 16, 8, True, -142, -6), (7, -2, 8, 8, True, -3, 1), (5, 0, 8, 8, False, 255, 5),
    (-5, 0, 8, 8, True, -1, -5), (-128, -1, 8, 8, True, -128, 0), (2 ** 128 - 1, 3, 128, 8, False, (2 ** 128 - 1) // 3, 0)])
def test_riscv_golden(a, b, wn, wd, signed, q, r):
    o = ops.op("divider")
    res = o.golden(a & ((1 << wn) - 1), b & ((1 << wd) - 1), wn, wd, signed, signed)
    out = o.outputs(res, wn, wd, signed, signed)
    assert (out["quotient"]["value"], out["remainder"]["value"]) == (str(q), str(r))


def test_random_pairs_follow_the_bench():
    o, rng = ops.op("divider"), random.Random(1)
    pairs = [o.rand_pair(rng, 32, 32, True, True) for _ in range(200)]
    assert all(0 <= x < 2 ** 32 and 0 <= y < 2 ** 32 for x, y in pairs)
    assert sum(1 for x, _ in pairs if x < 2 ** 16) > 15                 # shortened (positive) operands occur


def test_board_plan_picks_a_signed_build_for_a_negative_operand():
    p = board.plan({"block": "divider", "design": "rest", "a": "1000", "b": "-7"})
    assert p["build"]["a_signed"] and p["build"]["b_signed"] and p["expected"]["quotient"]["value"] == "-142"
    with pytest.raises(JobError) as e:
        board.plan({"block": "divider", "design": "r8", "a": "1", "b": "1"})
    assert e.value.code == "no_build"
    with pytest.raises(JobError) as e:
        board.plan({"block": "divider", "design": "c_sw", "a": "1", "b": "1"})
    assert e.value.code == "bad_design"


def test_sim_plan_generics_and_expected_latency():
    p = sim.plan({"block": "divider", "design": "r4", "a": "100000", "b": "7"})
    assert p["generics"] == {"WN": 32, "WD": 8, "SIGNED": 0, "VARIANT": 3, "BITS_PER_CYCLE": 4}
    assert p["expected_cycles"] == 10                                    # ceil(32 / 4) + 2
    assert sim.plan({"block": "divider", "design": "rest", "a": "1", "b": "1"})["expected_cycles"] == 9
    assert sim.plan({"block": "divider", "design": "p2", "a": "1", "b": "1", "wn": 64})["expected_cycles"] == 34
    assert sim.plan({"block": "divider", "design": "nrt", "a": "1", "b": "1"})["expected_cycles"] is None
    with pytest.raises(JobError) as e:                                   # Dadda-tree variants: verified to 64 bits
        sim.plan({"block": "divider", "design": "nrt", "a": str(2 ** 100), "b": "3"})
    assert e.value.code == "too_large"
    tb = sim.testbench(sim._design("p1", "divider"), "divider")
    assert ".q(p[WN-1:0]), .r(p[PW-1:WN])" in tb and "parameter bit SIGNED" in tb


def test_nios_division_plan():
    p = nios.plan({"block": "divider", "a": "128", "b": "0"})
    assert (p["width"], p["routines"]) == (8, ["c_u8", "sd_u8"])
    assert (p["expected"]["quotient"]["value"], p["expected"]["remainder"]["value"]) == ("255", "128")
    assert p["stored"]["sd_u8"]["cal_cycles"] == 18 and p["special"]
    assert nios.routines("divider")[0] == "sd_u8" and nios.routines("divider")[10] == "c_u8"
    c = nios.MAIN_C.read_text()
    assert "sd_u8, sd_s8" in c and "VL_BENCH_DIV" in c
