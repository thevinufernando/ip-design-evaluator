"""Matrix multiplier block: data mapping, verification totals (ANALYSIS_REPORT §4), input checks, plans and race."""
import pytest

from verilab.data import source as src
from verilab.jobs import JobError
from verilab.live import matrix as M
from verilab.live import race

A3 = [["1", "-2", "3"], ["4", "5", "-6"], ["-7", "8", "9"]]
B3 = [["9", "8", "7"], ["6", "-5", "4"], ["3", "2", "-1"]]


def test_matrix_data_maps_to_designs():
    assert {r["design"] for r in src.board_results("matrix")} == {"sa", "fd"}
    b = {x["name"]: x for x in src.builds("matrix")}
    assert (b["sa_5x5_w16_s"]["design"], b["sa_5x5_w16_s"]["n"], b["sa_5x5_w16_s"]["wa"], b["sa_5x5_w16_s"]["a_signed"]) == ("sa", 5, 16, True)
    assert all(x["design"] for x in src.sweeps("matrix")) and all(x["design"] for x in src.sim_results("matrix"))
    assert {r["design"] for r in src.summary("matrix")} == {d["key"] for d in src.designs("matrix")}


def test_matrix_verification_totals():
    v = src.verification("matrix")
    t = v["totals"]
    assert (t["sim_configs"], t["sim_vectors"], t["sim_errors"]) == (32, 66576, 0)        # runs, rows of C
    assert (t["board_configs"], t["board_vectors"], t["board_errors"]) == (22, 6140, 0)   # matrix products
    assert (t["sw_routines"], t["sw_vectors"], t["sw_errors"]) == (24, 384, 0)
    assert v["units"]["board"] == "matrix products"


def test_parse_widths_signs_and_cell_errors():
    p = M.parse({"n": 3, "a": A3, "b": B3})
    assert (p["w"], p["signed"]) == (8, True)
    assert M.parse({"n": 3, "a": [["200"] * 3] * 3, "b": B3 and [["1"] * 3] * 3})["w"] == 8      # unsigned 8-bit
    assert M.parse({"n": 3, "a": [["200"] * 3] * 3, "b": [["-1"] * 3] * 3})["w"] == 16           # signed needs 16
    for args, code in [({"n": 4, "a": [], "b": []}, "bad_matrix"), ({"n": 3, "a": A3[:2], "b": B3}, "bad_matrix"),
                       ({"n": 3, "a": [["x", "1", "2"]] * 3, "b": B3}, "bad_matrix"), ({"n": 3, "a": [["70000"] * 3] * 3, "b": B3}, "bad_matrix")]:
        with pytest.raises(JobError) as e:
            M.parse(args)
        assert e.value.code == code
    with pytest.raises(JobError) as e:
        M.parse({"n": 3, "a": [["x", "1", "2"], ["1", "y", "2"], ["1", "2", "3"]], "b": B3})
    assert [(c["row"], c["col"]) for c in e.value.data["cells"]] == [(0, 0), (1, 1)]


def test_slices_rows_and_golden():
    a = [[1, 2], [3, 4]]
    b = [[5, 6], [7, 8]]
    s = M.slices(a, b, 8)
    assert s[0] == (1 | 3 << 8, 5 | 6 << 8) and s[1] == (2 | 4 << 8, 7 | 8 << 8)        # column k of A, row k of B
    c = M.product(a, b)
    assert c == [[19, 22], [43, 50]]
    rows = M.golden_rows([[-1, 2], [3, -4]], 17)
    assert M.unpack_rows(rows, 2, 17, True) == [[-1, 2], [3, -4]]


def test_board_and_sim_plans():
    p = M.board_plan({"design": "sa", "n": 3, "a": A3, "b": B3})
    assert p["build"]["name"] == "sa_3x3_w8_s" and p["expected"]["c"][0] == ["6", "24", "-4"] and p["cw"] == 18
    with pytest.raises(JobError) as e:                                  # 7 x 7 x 16 systolic does not fit
        M.board_plan({"design": "sa", "n": 7, "a": [["300"] * 7] * 7, "b": [["1"] * 7] * 7})
    assert e.value.code == "no_build" and "does not fit" in e.value.hint
    s = M.sim_plan({"design": "fd_p4", "n": 7, "a": [["1"] * 7] * 7, "b": [["1"] * 7] * 7, "width": 16})
    assert s["generics"] == {"N": 7, "W": 16, "SIGNED": 0, "P": 4} and s["expected_cycles"] == 61
    assert M.sim_plan({"design": "sa", "n": 5, "a": [["1"] * 5] * 5, "b": [["1"] * 5] * 5})["expected_cycles"] == 17   # 3N + 2
    tb = M.testbench(M._design("sa"))
    assert "systolic_mm" in tb and "t_last - t_first" in tb


def test_matrix_race():
    r = race.plan_matrix({"n": 3, "a": A3, "b": B3, "designs": ["sa", "fd", "fd_p16"], "targets": ["board", "sim", "nios"]})
    lanes = {x["design"]: x for x in r["lanes"]}
    assert set(lanes) == {"sa", "fd", "fd_p16", "mm_sw", "mmn_sw"} and r["jobs"]["board"] == "board.matmul"
    assert lanes["sa"]["targets"]["board"]["plan"]["build"]["name"] == "sa_3x3_w8_s"
    assert lanes["fd_p16"]["targets"]["board"]["error"]["code"] == "no_build" and lanes["fd_p16"]["targets"]["sim"]["ok"]
    assert lanes["sa"]["stored"]["board_latency_cycles"] == 11 and lanes["mm_sw"]["routine"] == "mm_s8_3"
