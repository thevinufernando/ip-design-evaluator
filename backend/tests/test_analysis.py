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


def test_divider_headline_facts_match_its_analysis_report():
    """divider/analysis/ANALYSIS_REPORT.md §1: restoring smallest (73-1,018 LEs), trimmed combinational
    fastest, software 197-5,954 cycles (3.8-114x, 18-342x worst), measured = 62-70 % of STA over 8 probes."""
    h = an.headline("divider")
    assert h["smallest_design"] == "rest" and [h["smallest"][w]["le"] for w in (8, 16, 32, 64, 128)] == [73, 131, 260, 496, 1018]
    assert h["fastest"]["design"] == "ct" and h["no_fit"] == []
    sw = h["software"]
    assert (round(sw["cycles_min"]), round(sw["cycles_max"]), sw["worst_cycles_max"]) == (197, 5954, 21628)
    assert (sw["speedup_min"], round(sw["speedup_max"]), round(sw["speedup_worst_min"]), round(sw["speedup_worst_max"])) == (3.8, 114, 18, 342)
    assert (sw["hw_cycles_min"], sw["hw_cycles_max"]) == (2, 378)
    ap = h["sta_vs_measured"]["all_probes"]
    assert (round(ap["min"]), round(ap["max"]), ap["n"]) == (62, 70, 8)
    assert all(h["highest_throughput"][w]["design"] == "p1" for w in (8, 16, 32, 64))


def test_matrix_headline_facts_match_its_analysis_report():
    """matrix_multiplier/analysis/ANALYSIS_REPORT.md §1 / §5 / §10 (unsigned configurations)."""
    h = an.headline_matrix("matrix")
    t = h["highest_throughput"]
    assert t["design"] == "sa" and (round(t["own_mmat"]["min"]), round(t["own_mmat"]["max"])) == (18, 43)
    assert (round(t["board_mmat"]["min"]), round(t["board_mmat"]["max"])) == (7, 17)
    assert (h["best_gmac"]["design"], h["best_gmac"]["n"], h["best_gmac"]["width"], h["best_gmac"]["gmac_per_s"]) == ("sa", 7, 8, 6.166)
    assert h["smallest"]["design"] == "fd" and (round(h["smallest"]["ratio"]["min"], 2), round(h["smallest"]["ratio"]["max"], 2)) == (1.97, 3.26)
    assert h["area_time"]["design"] == "fd" and (round(h["area_time"]["ratio"]["min"], 1), round(h["area_time"]["ratio"]["max"], 2)) == (1.6, 2.75)
    assert [(x["n"], x["width"]) for x in h["no_fit"]] == [(7, 16)] and h["no_fit"][0]["le"] == 37761
    sw = h["software"]
    assert (round(sw["cycles_min"]), round(sw["cycles_max"])) == (2552, 65776)
    assert (round(sw["latency_speedup"]["min"]), round(sw["latency_speedup"]["max"])) == (150, 1317)
    assert (round(sw["throughput_speedup"]["min"]), round(sw["throughput_speedup"]["max"])) == (284, 4327)
