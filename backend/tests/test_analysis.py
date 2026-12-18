"""The Analysis facts are derived from the stored data and must equal the HANDOFF §8 headline facts."""
from fastapi.testclient import TestClient

from verilab.data import analysis as an
from verilab.main import app


def test_headline_facts_match_handoff():
    h = an.headline("multiplier")
    f = h["fastest"]
    assert (f["design"], f["width"], f["measured_ns"]) == ("dad", 64, 16.719)
    assert f["board_cycles"] == {"cycles": 2, "max_width": 64}
    assert h["smallest_design"] == "v2" and [h["smallest"][w]["le"] for w in (8, 16, 32, 64, 128)] == [40, 66, 115, 212, 405]
    assert {(x["design"], x["width"], x["le"]) for x in h["no_fit"]} == {("sa", 128, 33023), ("arr", 128, 48815)}
    assert round(h["software"]["cycles_min"]) == 128 and round(h["software"]["cycles_max"]) == 14226
    assert round(h["software"]["speedup_min"]) == 13 and round(h["software"]["speedup_max"]) == 1829
    sq = h["sta_vs_measured"]["square_unsigned"]
    assert (round(sq["min"]), round(sq["max"]), sq["n"]) == (58, 73, 16)


def test_dominated_designs_are_array_and_wallace():
    dom = {(d["design"], d["by"]) for d in an.dominance(an._rows("multiplier"))}
    assert {d for d, _ in dom} == {"arr", "wal"} and ("arr", "dad") in dom and ("wal", "dad") in dom


def test_option_pairs_differ_in_one_option():
    groups = {g["key"]: g for g in an.options("multiplier")}
    assert set(groups) >= {"signed", "swap", "final_adder"}
    fa = groups["final_adder"]["pairs"]
    assert {p["design"] for p in fa} == {"arr"} and {p["wa"] for p in fa} == {8, 16, 32, 64}
    for g in groups.values():
        for p in g["pairs"]:
            assert p["a"]["config"] != p["b"]["config"]


def test_analysis_endpoint():
    r = TestClient(app).get("/api/blocks/multiplier/analysis")
    assert r.status_code == 200 and r.json()["origin"] == "stored" and len(r.json()["data"]["delay"]) == 35
