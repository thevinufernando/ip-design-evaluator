"""Error catalogue, structured API errors, retry, and the divider / matrix input checks."""
import re
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from verilab.errors import CATALOG
from verilab.jobs import JobError, manager
from verilab.live import reference
from verilab.main import app

client = TestClient(app)
SRC = Path(__file__).resolve().parents[1] / "verilab"


def test_every_error_code_is_catalogued():
    used = set()
    for f in SRC.rglob("*.py"):
        t = f.read_text(encoding="utf-8")
        used |= set(re.findall(r'(?:JobError|FpgaError)\(\s*"([a-z_]+)"', t))
        for x, y in re.findall(r'JobError\(\s*"([a-z_]+)" if [^,]+? else "([a-z_]+)"', t):   # "a" if cond else "b"
            used |= {x, y}
    used |= {"compile_failed", "simulation_failed"}                       # f"{what}_failed" in sim.py
    missing = sorted(c for c in used if c not in CATALOG)
    assert not missing, missing


def test_job_error_gets_catalogue_title_and_hint():
    e = JobError("no_cable", "USB-Blaster not detected").as_dict()
    assert e["title"] == "Board not connected" and e["category"] == "board" and "USB" in e["hint"]


def test_api_errors_are_structured():
    r = client.get("/api/nope")
    assert r.status_code == 404 and r.json()["detail"]["code"] == "not_found"
    r = client.post("/api/live/board/plan", json={"design": "dad", "a": "1" * 200, "b": "2"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "too_large" and r.json()["detail"]["title"]
    cat = client.get("/api/errors").json()
    assert cat["errors"]["questa_license"]["category"] == "licence" and "board" in cat["categories"]


def test_retry_resubmits_the_original_request():
    with TestClient(app):
        j = manager.submit("selftest.sim", {"delay": 0.01, "fail_at": "check"})
        while j.state in ("queued", "running"):
            time.sleep(0.02)
        assert j.state == "failed" and j.error["title"]
        r = client.post(f"/api/jobs/{j.id}/retry")
        assert r.status_code == 201 and r.json()["id"] != j.id and r.json()["kind"] == "selftest.sim"
        assert manager.get(r.json()["id"]).request == j.request


@pytest.mark.parametrize("a,b,q,r", [(7, 2, 3, 1), (-7, 2, -3, -1), (7, -2, -3, 1), (-7, -2, 3, -1), (0, 5, 0, 0)])
def test_divider_truncates_toward_zero(a, b, q, r):
    d = reference.divide({"a": str(a), "b": str(b)})
    assert (d["quotient"]["value"], d["remainder"]["value"]) == (str(q), str(r))


def test_divider_riscv_special_cases():
    """The dividers' RISC-V rules: b = 0 -> q = all ones, r = dividend; MIN / -1 -> q = MIN, r = 0."""
    d = reference.divide({"a": "5", "b": "0"})
    assert (d["quotient"]["value"], d["remainder"]["value"]) == ("255", "5") and d["special"]
    d = reference.divide({"a": "-5", "b": "0"})
    assert (d["quotient"]["value"], d["remainder"]["value"]) == ("-1", "-5")
    d = reference.divide({"a": "-128", "b": "-1"})             # 8-bit signed: wraps to MIN
    assert (d["quotient"]["value"], d["remainder"]["value"], d["wn"]) == ("-128", "0", 8) and "MIN" in d["special"]
    d = reference.divide({"a": "-128", "b": "-1", "wn": 16})  # 16-bit dividend: no overflow
    assert d["quotient"]["value"] == "128"
    d = reference.divide({"a": "100000", "b": "7"})           # mixed widths: 32 / 8
    assert (d["wn"], d["wd"], d["quotient"]["value"], d["remainder"]["value"]) == (32, 8, "14285", "5")
    with pytest.raises(JobError) as e:
        reference.divide({"a": str(2 ** 128), "b": "1"})
    assert e.value.code == "too_large"


def test_matrix_product_and_cell_errors():
    m = reference.matrix({"size": 3, "a": [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]],
                          "b": [["1", "0", "0"], ["0", "1", "0"], ["0", "0", "1"]]})
    assert m["c"] == [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]] and m["multiplications"] == 27
    with pytest.raises(JobError) as e:
        reference.matrix({"size": 3, "element_width": 8, "a": [["1", "x", "3"], ["4", "500", "6"], ["7", "8", "9"]],
                          "b": [["0"] * 3] * 3})
    assert e.value.code == "bad_matrix" and [(c["row"], c["col"]) for c in e.value.data["cells"]] == [(0, 1), (1, 1)]
    with pytest.raises(JobError):
        reference.matrix({"size": 4, "a": [], "b": []})
    r = client.post("/api/live/divider/check", json={"a": "x", "b": "0"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_input"
