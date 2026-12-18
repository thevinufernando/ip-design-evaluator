"""The data layer must reproduce the headline facts of HANDOFF.md §4 and §8 from the source files.
The expected values below are test oracles only; the app itself never hard-codes them."""
import pytest
from fastapi.testclient import TestClient

from verilab.data import source as src
from verilab.main import app

client = TestClient(app)


def row(design, width):
    return next(r for r in src.summary("multiplier") if r["design"] == design and r["width"] == width)


def test_blocks_status():
    st = {b["id"]: b["status"] for b in src.blocks()}
    assert st["multiplier"] == "active"
    # the divider is being developed in the design project: in_development once a project folder exists
    assert st["divider"] in ("planned", "in_development", "active") and st["matrix"] in ("planned", "in_development")


def test_smallest_design_v2():
    assert [row("v2", w)["le"] for w in (8, 16, 32, 64, 128)] == [40, 66, 115, 212, 405]


def test_fastest_dadda_64():
    r = row("dad", 64)
    assert r["measured_window_ns"] == pytest.approx(16.719)
    assert r["board_latency_cycles"] == 2


def test_128_bit_combinational_does_not_fit():
    assert (row("sa", 128)["fit"], row("sa", 128)["le"]) == (0, 33023)
    assert (row("arr", 128)["fit"], row("arr", 128)["le"]) == (0, 48815)


def test_software_vs_hardware_range():
    c = [r["board_latency_cycles"] for r in src.summary("multiplier") if r["design"] == "c_sw"]
    assert round(min(c)) == 128 and round(max(c)) == 14226
    sp = [r["speedup_vs_c_board"] for r in src.summary("multiplier") if r.get("speedup_vs_c_board")]
    assert round(min(sp)) == 13 and round(max(sp)) == 1829


def test_verification_totals():
    t = src.verification("multiplier")["totals"]
    assert t["sim_configs"] == 832 and t["sim_errors"] == 0
    assert t["board_vectors"] == 127561 and t["board_errors"] == 0
    assert t["sw_vectors"] == 960 and t["sw_errors"] == 0
    assert t["delay_probes"] == 35


def test_nios_system_from_reports():
    n = src.nios_system()
    assert (n["le"], n["registers"], n["m9k"], n["fmax_mhz"]) == (5324, 2952, 38, 70.21)


def test_design_attribution():
    sweeps = src.sweeps("multiplier")
    assert {r["design"] for r in sweeps} >= {"sa", "v1", "v2", "r2", "r4", "r8", "arr", "wal", "dad"}
    board = src.board_results("multiplier")
    assert all(r["design"] for r in board), [r["name"] for r in board if not r["design"]]
    assert all(r["design"] for r in src.delay_results("multiplier"))


def test_builds_and_sof_inventory():
    b = {x["name"]: x for x in src.builds("multiplier")}
    assert b["dad_32x32_uu"]["sof_available"] and b["dad_32x32_uu"]["design"] == "dad"
    assert b["probe_wal_8x8_uu"]["probe"] and b["probe_wal_8x8_uu"]["design"] == "wal"
    assert b["v2_8x64_us_noswap"]["suffix"] == "noswap"


def test_delay_curve_shape():
    c = src.delay_curve("multiplier", "probe_dad_32x32_uu")
    assert c["fine"] and c["fine"][0]["ns"] < c["fine"][-1]["ns"]
    assert c["design"] == "dad"


def test_api_endpoints():
    for url in ["/api/meta", "/api/blocks", "/api/blocks/multiplier/summary", "/api/blocks/multiplier/sweeps",
                "/api/blocks/multiplier/board", "/api/blocks/multiplier/board/dad_32x32_uu",
                "/api/blocks/multiplier/delay/probe_dad_32x32_uu", "/api/blocks/multiplier/sim",
                "/api/blocks/multiplier/builds", "/api/blocks/multiplier/verification",
                "/api/blocks/multiplier/figures", "/api/software/baseline", "/api/software/vs-hw",
                "/api/software/system", "/api/reports", "/api/reports/multiplier-analysis"]:
        r = client.get(url)
        assert r.status_code == 200, url
        assert url == "/api/meta" or r.json()["origin"] == "stored"
    assert client.get("/api/blocks/nope/summary").status_code == 404


def test_source_file_guard():
    assert client.get("/api/source-file", params={"path": "multiplier/analysis/figures/pareto_32_64.svg"}).status_code == 200
    assert client.get("/api/source-file", params={"path": "multiplier/tree_multiplier/rtl/tree_mult_core.sv"}).status_code == 200
    for bad in ["../ip_design_evaluator/HANDOFF.md", "CLAUDE.md", ".git/config",
                "multiplier/tree_multiplier/output_files/board/dad_8x8_uu.sof"]:
        assert client.get("/api/source-file", params={"path": bad}).status_code in (403, 404), bad


def test_probe_names_are_resolved_per_project():
    sa = src.delay_curve("multiplier", "probe_64x64_uu", "shift_and_add_core")
    arr = src.delay_curve("multiplier", "probe_64x64_uu", "array_multiplier")
    assert (round(sa["window_core_ns"], 3), round(arr["window_core_ns"], 3)) == (75.156, 46.562)   # JSON keeps full precision
    assert (sa["design"], arr["design"]) == ("sa", "arr")
    with pytest.raises(src.NotFound):
        src.delay_curve("multiplier", "probe_64x64_uu")             # ambiguous without the project
    assert client.get("/api/blocks/multiplier/delay/probe_64x64_uu", params={"project": "array_multiplier"}).json()["data"]["design"] == "arr"
