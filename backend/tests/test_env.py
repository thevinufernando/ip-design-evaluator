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
    assert set(st["capabilities"]) == {"simulate", "board", "nios"}


def test_env_api():
    r = TestClient(app).get("/api/env")
    assert r.status_code == 200 and any(c["id"] == "board" for c in r.json()["checks"])
