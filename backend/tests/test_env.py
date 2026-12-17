from fastapi.testclient import TestClient

from verilab import envcheck
from verilab.main import app

OK = """1) USB-Blaster [USB-0]
  020F30DD   10CL025(Y|Z)/EP3C25/EP4CE22
    Node 0C006E00  Virtual JTAG #0
"""
BROKEN = """1) USB-Blaster [USB-0]
  Unable to read device chain - JTAG chain broken
"""
NONE = "No JTAG hardware available\n"


def test_parse_ok():
    p = envcheck.parse_jtagconfig(OK)
    dev = p["cables"][0]["devices"][0]
    assert dev["idcode"] == "020F30DD" and dev["nodes"][0]["name"] == "Virtual JTAG #0"
    assert envcheck._classify_loaded(dev["nodes"]) == "bench"


def test_parse_broken_and_none():
    p = envcheck.parse_jtagconfig(BROKEN)
    assert p["cables"][0]["devices"] == [] and "chain broken" in p["cables"][0]["error"]
    assert envcheck.parse_jtagconfig(NONE)["no_hardware"]


def test_status_shape():
    st = envcheck.status(include_board=False)
    ids = {c["id"] for c in st["checks"]}
    assert {"source", "board_builds", "quartus_tools", "questa_tools", "nios_tools", "questa_license"} <= ids
    assert set(st["capabilities"]) == {"source", "simulate", "board", "nios"}


def test_env_api():
    r = TestClient(app).get("/api/env")
    assert r.status_code == 200 and any(c["id"] == "board" for c in r.json()["checks"])


def _c(cid, state, detail=""):
    return envcheck.Check(cid, "g", cid, state, detail)


def test_unplugged_board_is_red_only_on_board_light():
    source = envcheck._cap("Design project", [_c("source", "ok")])
    board = envcheck._cap("FPGA board run", [_c("quartus_tools", "ok"), _c("board", "error", "USB-Blaster not detected")],
                          [("design project", source)])
    nios = envcheck._cap("Nios V", [_c("nios_tools", "ok")], [("design project", source), ("board", board)])
    assert board["state"] == "error"
    assert nios["state"] == "blocked" and nios["blocked_by"] == ["board"]
    assert any("USB-Blaster not detected" in r for r in nios["reasons"])


def test_own_failure_stays_red_and_missing_source_blocks_all():
    source = envcheck._cap("Design project", [_c("source", "error", "not found")])
    board = envcheck._cap("FPGA board run", [_c("board", "ok")], [("design project", source)])
    nios = envcheck._cap("Nios V", [_c("nios_tools", "error", "missing: cmake")], [("design project", source), ("board", board)])
    assert source["state"] == "error" and board["state"] == "blocked" and nios["state"] == "error"
