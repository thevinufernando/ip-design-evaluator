"""Design Explorer data: report sections and RTL comments per design, and the tree schedule model."""
from fastapi.testclient import TestClient

from verilab.data import explain as ex
from verilab.data import source as src
from verilab.main import app


def test_every_design_has_an_explanation_and_files():
    for d in src.designs("multiplier"):
        e = ex.explain("multiplier", d["key"])
        assert e["sections"], d["key"]
        assert all(s["markdown"] for s in e["sections"]), d["key"]
        assert e["files"], d["key"]
    assert "single" in ex.explain("multiplier", "v2")["rtl_comment"].lower()     # seq_mult_v2.sv header


def test_tree_schedule_matches_report_table_1():
    expect = {8: ((36, 25, 11), (35, 7, 15)), 16: ((196, 78, 25), (195, 15, 31)), 32: ((900, 216, 55), (899, 31, 63))}
    for w, (wal, dad) in expect.items():
        sw, sd = ex.tree_schedule(w, w, "wallace")["stats"], ex.tree_schedule(w, w, "dadda")["stats"]
        assert (sw["fa"], sw["ha"], sw["cpa_bits"]) == wal and (sd["fa"], sd["ha"], sd["cpa_bits"]) == dad
    s = ex.tree_schedule(8, 8, "dadda")
    assert s["stages"][0]["heights"][7] == 8 and max(s["stages"][-1]["heights"]) <= 2


def test_explorer_endpoints():
    c = TestClient(app)
    assert c.get("/api/blocks/multiplier/designs/dad/explain").json()["data"]["model"] == "tree"
    assert c.get("/api/tree-schedule", params={"w": 16, "tree": "wallace"}).json()["data"]["stats"]["stages"] == 6
    assert c.get("/api/tree-schedule", params={"w": 200}).status_code == 404
