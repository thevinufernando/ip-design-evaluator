"""Questa simulation: planning, testbench generation and the VCD reader (no Questa needed).
Set VERILAB_HW_TESTS=1 to also run one real simulation."""
import os
import time
from pathlib import Path

import pytest

from verilab.jobs import JobError, manager
from verilab.live import sim
from verilab.live.vcd import parse_vcd


def test_plan_widths_and_expected_cycles():
    p = sim.plan({"design": "v2", "a": "200", "b": "-3"})
    assert (p["wa"], p["wb"], p["a_signed"], p["b_signed"]) == (8, 8, False, True)
    assert p["expected"]["value"] == "-600" and p["expected_cycles"] == 9
    p = sim.plan({"design": "r8", "a": "4000000000", "b": "3"})
    assert (p["wa"], p["wb"], p["expected_cycles"]) == (32, 8, 2)          # swap: 8-bit multiplier / 8 + 1
    p = sim.plan({"design": "r8", "a": "4000000000", "b": "3", "options": {"AUTO_SWAP": 0}})
    assert p["expected_cycles"] == 2                                       # b is already the narrow one
    p = sim.plan({"design": "wal", "a": str(2 ** 127 - 1), "b": "1"})
    assert p["wa"] == 128 and p["expected_cycles"] is None                 # simulated though never built


def test_plan_errors():
    for params, code in [({"design": "dad", "a": str(2 ** 128), "b": "1"}, "too_large"),
                         ({"design": "wal", "a": "1", "b": "2", "options": {"AUTO_SWAP": 0}}, "bad_input"),
                         ({"design": "c_sw", "a": "1", "b": "2"}, "bad_design"),
                         ({"design": "v2", "a": "300", "b": "2", "wa": 8}, "bad_input"),
                         ({"design": "v2", "a": "x", "b": "2"}, "bad_input")]:
        with pytest.raises(JobError) as e:
            sim.plan(params)
        assert e.value.code == code, params


def test_testbench_uses_design_module_and_sources_exist():
    for key in ("sa", "v1", "r4", "arr", "dad"):
        d = sim._design(key)
        tb = sim.testbench(d)
        assert f"{d['sim']['module']} #(" in tb and "VERILAB_RESULT" in tb
        assert all(f.exists() for f in sim._sources(d))
        assert not any("/tb/" in f.as_posix() for f in sim._sources(d))


VCD = """$timescale 1ps $end
$scope module verilab_tb $end
$var parameter 32 ! WA $end
$var reg 1 " clk $end
$var wire 1 # p [1] $end
$var wire 1 $ p [0] $end
$var reg 4 % a [3:0] $end
$scope module dut $end
$var wire 1 & clk $end
$var reg 2 ' st [1:0] $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
$dumpvars
0"
x#
x$
b0000 %
0&
b00 '
$end
#10
1"
1#
0$
b1010 %
1&
b01 '
#20
0"
0&
"""


def test_vcd_merges_bits_and_drops_copies(tmp_path: Path):
    f = tmp_path / "w.vcd"
    f.write_text(VCD)
    w = parse_vcd(f)
    names = [s["id"] for s in w["signals"]]
    assert names == ["verilab_tb.clk", "verilab_tb.p", "verilab_tb.a", "verilab_tb.dut.st"]   # no WA, no dut.clk copy
    p = next(s for s in w["signals"] if s["name"] == "p")
    assert p["width"] == 2 and p["changes"] == [[0, "x"], [10, "2"]]
    a = next(s for s in w["signals"] if s["name"] == "a")
    assert a["changes"] == [[0, "0"], [10, "a"]] and w["end_time"] == 20 and w["timescale_fs"] == 1000


@pytest.mark.skipif(not os.environ.get("VERILAB_HW_TESTS"), reason="needs Questa (set VERILAB_HW_TESTS=1)")
def test_real_simulation():
    j = manager.submit("sim.multiply", {"design": "v2", "a": "200", "b": "-3"})
    end = time.time() + 120
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.2)
    assert j.state == "done", j.error
    assert j.result["product"]["value"] == "-600" and j.result["latency_cycles"] == 9
