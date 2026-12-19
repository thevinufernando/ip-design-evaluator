"""Race planning: lanes per design and target, stored reference at the operand width, software lanes."""
import pytest

from verilab.jobs import JobError
from verilab.live import race


def test_race_lanes_and_stored_reference():
    r = race.plan({"a": "12345", "b": "-678", "designs": ["dad", "v2", "r2", "c_sw"], "targets": ["board", "sim", "nios"]})
    assert (r["width"], r["signed"]) == (16, True)
    lanes = {l["design"]: l for l in r["lanes"]}
    assert set(lanes) == {"dad", "v2", "r2", "c_sw", "sa_sw"}            # software lanes come from the Nios target
    assert lanes["dad"]["targets"]["board"]["plan"]["build"]["name"] == "dad_16x16_ss"
    assert lanes["dad"]["stored"]["board_source"] == "board" and lanes["dad"]["stored"]["board_latency_cycles"] == 2
    assert lanes["v2"]["targets"]["board"]["plan"]["build"]["wa"] > 16          # only a wider v2 build exists
    assert lanes["v2"]["stored"]["board_source"] == "formula"                  # 16-bit v2 latency is derived
    assert lanes["r2"]["targets"]["board"]["ok"] is False and lanes["r2"]["targets"]["board"]["error"]["code"] == "no_build"
    assert lanes["r2"]["targets"]["sim"]["ok"] is True                          # the simulator runs any width
    assert lanes["c_sw"]["routine"] == "c_s16" and lanes["sa_sw"]["routine"] == "sa_s16"


def test_race_needs_targets_and_designs():
    with pytest.raises(JobError):
        race.plan({"a": "1", "b": "2", "designs": ["dad"], "targets": []})
    with pytest.raises(JobError):
        race.plan({"a": "1", "b": "2", "designs": [], "targets": ["board"]})
    assert race.plan({"a": "1", "b": "2", "designs": [], "targets": ["nios"]})["nios"]["ok"]


def test_divider_race_lanes():
    r = race.plan({"block": "divider", "a": "-1000", "b": "7", "designs": ["rest", "p1", "r8", "nrt", "c_sw"],
                   "targets": ["board", "sim", "nios"]})
    assert (r["width"], r["signed"], r["jobs"]["board"]) == (16, True, "board.divide")
    lanes = {l["design"]: l for l in r["lanes"]}
    assert set(lanes) == {"rest", "p1", "r8", "nrt", "c_sw", "sd_sw"}
    assert lanes["rest"]["targets"]["board"]["plan"]["build"]["name"] == "v1_32x32_ss"
    assert lanes["r8"]["targets"]["board"]["error"]["code"] == "no_build"          # no radix-256 bitstream
    assert lanes["r8"]["targets"]["sim"]["plan"]["expected_cycles"] == 4            # ceil(16 / 8) + 2
    assert lanes["sd_sw"]["routine"] == "sd_s16"
    assert lanes["p1"]["targets"]["sim"]["plan"]["expected"]["quotient"]["value"] == "-142"
