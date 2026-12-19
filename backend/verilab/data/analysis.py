"""Facts and comparisons for the Analysis section, derived from the stored results only.

Nothing here is typed in: every number is read from summary.csv, the sweeps or the delay results,
and derived values carry how they were derived (e.g. a percentage of two stored numbers).
The tests check that the derived facts equal the headline facts of HANDOFF.md §8.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Any

from . import source as src

DEVICE_KEY = "logic_elements"


def _rows(block: str) -> list[dict]:
    return src.summary(block)


def _by_design(rows: list[dict]) -> dict[str, dict[int, dict]]:
    out: dict[str, dict[int, dict]] = defaultdict(dict)
    for r in rows:
        out[r["design"]][r["width"]] = r
    return out


def dominance(rows: list[dict], metric: str = "latency_ns") -> list[dict]:
    """Design X is dominated by Y when, at every width where both fit and have both numbers, Y has
    no more LEs and no more `metric`, and is strictly better in at least one (>= 2 common widths)."""
    hw = {d: ws for d, ws in _by_design(rows).items() if next(iter(ws.values()))["kind"] != "sw"}
    out = []
    for x, xs in hw.items():
        for y, ys in hw.items():
            if x == y:
                continue
            common = [w for w in xs if w in ys and xs[w].get("fit") == 1 and ys[w].get("fit") == 1
                      and xs[w].get(metric) is not None and ys[w].get(metric) is not None]
            if len(common) < 2:
                continue
            le_ok = all(ys[w]["le"] <= xs[w]["le"] for w in common)
            m_ok = all(ys[w][metric] <= xs[w][metric] for w in common)
            strict = any(ys[w]["le"] < xs[w]["le"] or ys[w][metric] < xs[w][metric] for w in common)
            if le_ok and m_ok and strict:
                out.append({"design": x, "by": y, "widths": common,
                            "label": xs[common[0]]["label"], "by_label": ys[common[0]]["label"]})
    return out


def _metrics(block: str) -> dict:
    return src.block_def(block).get("metrics") or {"board_throughput": "board_mops", "throughput": "throughput_mops",
                                                    "op": "product", "ops": "products"}


def headline(block: str) -> dict[str, Any]:
    rows = _rows(block)
    met = _metrics(block)
    hw = [r for r in rows if r["kind"] != "sw"]
    sw = [r for r in rows if r["kind"] == "sw"]
    widths = sorted({r["width"] for r in rows})
    device_le = src.registry()["device"][DEVICE_KEY]
    delay = src.delay_results(block)

    # measured propagation delay per (design, W): summary column when present (multiplier), else the
    # square unsigned delay probes (divider: shift_and_substract_core)
    measured: dict[tuple[str, int], float] = {}
    sta: dict[tuple[str, int], float] = {}
    for r in hw:
        if r.get("measured_window_ns"):
            measured[(r["design"], r["width"])] = r["measured_window_ns"]
            if r.get("sta_window_ns"):
                sta[(r["design"], r["width"])] = r["sta_window_ns"]
    if not measured:
        for r in delay:
            if r["wa"] == r["wb"] and not r["a_signed"] and not r["b_signed"] and r.get("design"):
                measured[(r["design"], r["wa"])] = r["window_core_ns"]
                sta[(r["design"], r["wa"])] = r["sta_slow_85c_window_ns"]
    w_fast = max((w for _, w in measured), default=None)
    fastest = None
    if w_fast is not None:
        key = min((k for k in measured if k[1] == w_fast), key=lambda k: measured[k])
        row = next((r for r in hw if (r["design"], r["width"]) == key), None)
        same = sorted((r for r in hw if r["design"] == key[0] and r.get("board_source") == "board"), key=lambda r: r["width"])
        cyc = row.get("board_latency_cycles") if row else None
        fastest = {"design": key[0], "label": row["label"] if row else key[0], "width": w_fast, "measured_ns": measured[key],
                   "latency_ns_sta": row.get("latency_ns") if row else None,
                   "board_cycles": None if cyc is None else {"cycles": cyc, "max_width": max(
                       (r["width"] for r in same if r["board_latency_cycles"] == cyc), default=w_fast)}}

    def best(key: str, lower: bool) -> dict:
        out = {}
        for w in widths:
            c = [r for r in hw if r["width"] == w and r.get("fit") != 0 and r.get(key)]
            if c:
                b = (min if lower else max)(c, key=lambda r: r[key])
                out[w] = {"design": b["design"], "label": b["label"], "value": b[key]}
        return out

    smallest = {w: {"design": v["design"], "label": v["label"], "le": v["value"]} for w, v in best("le", True).items()}
    smallest_design = {v["design"] for v in smallest.values()}
    no_fit = [{"design": r["design"], "label": r["label"], "width": r["width"], "le": r["le"]} for r in hw if r.get("fit") == 0]
    c_sw = [r for r in sw if r["design"] == "c_sw"]
    # speed-ups over board-MEASURED rows only (formula rows may not meet 50 MHz); scope given in the response
    board_only = src.block_def(block).get("speedup_scope", "all") == "board"   # as each block's analysis report states it
    meas = [r for r in hw if r.get("board_source") == "board"] if board_only else hw
    sp = [r["speedup_vs_c_board"] for r in meas if r.get("speedup_vs_c_board")]
    spw = [r["speedup_vs_c_worst_board"] for r in meas if r.get("speedup_vs_c_worst_board")]
    hw_cyc = [r["board_latency_cycles"] for r in meas if r.get("board_latency_cycles")]
    pct_all = [r["measured_vs_slow85_pct"] for r in delay if r.get("measured_vs_slow85_pct") is not None]
    pct_sq = [100 * measured[k] / sta[k] for k in measured if k in sta]
    return {
        "device_le": device_le, "op": met.get("op"), "ops": met.get("ops"),
        "fastest": fastest,
        "lowest_latency": best("latency_ns", True),
        "highest_throughput": best(met["throughput"], False),
        "smallest": smallest,
        "smallest_design": next(iter(smallest_design)) if len(smallest_design) == 1 else None,
        "no_fit": no_fit,
        "dominated": dominance(rows),
        "software": None if not c_sw else {
            "label": c_sw[0]["label"], "cycles_min": min(r["board_latency_cycles"] for r in c_sw),
            "cycles_max": max(r["board_latency_cycles"] for r in c_sw),
            "worst_cycles_max": max((r["sw_worst_cycles"] for r in c_sw if r.get("sw_worst_cycles")), default=None),
            "speedup_min": min(sp) if sp else None, "speedup_max": max(sp) if sp else None,
            "speedup_worst_min": min(spw) if spw else None, "speedup_worst_max": max(spw) if spw else None,
            "hw_cycles_min": min(hw_cyc) if hw_cyc else None, "hw_cycles_max": max(hw_cyc) if hw_cyc else None,
            "scope": "board-measured hardware rows" if board_only else "all hardware rows (board + formula)"},
        "sta_vs_measured": {
            "square_unsigned": {"min": min(pct_sq), "max": max(pct_sq), "n": len(pct_sq)} if pct_sq else None,
            "all_probes": {"min": min(pct_all), "max": max(pct_all), "n": len(pct_all)} if pct_all else None},
    }


# --------------------------------------------------------------------------- option comparisons
def _cfg(r: dict) -> dict:
    p = r["params"]
    wa = p.get("WA", p.get("WN", p.get("WIDTH")))          # multiplier WA/WB, divider WN/WD
    wb = p.get("WB", p.get("WD", p.get("WIDTH")))
    sa = p.get("A_SIGNED", p.get("SIGNED", 0))
    sb = p.get("B_SIGNED", p.get("SIGNED", 0))
    skip = ("WA", "WB", "WN", "WD", "WIDTH", "A_SIGNED", "B_SIGNED", "SIGNED")
    return {"wa": wa, "wb": wb, "sa": sa, "sb": sb, **{k: v for k, v in p.items() if k not in skip}}


def _point(r: dict) -> dict:
    return {"le": r.get("le_total") if r.get("status") == "ok" else r.get("map_le_estimate"),
            "fmax_mhz": r.get("fmax_slow_85c_mhz") if r.get("status") == "ok" else None,
            "levels": r.get("sta_slow_85c_logic_levels"), "fit": r.get("status") == "ok", "config": r.get("config")}


def options(block: str) -> list[dict]:
    """Pairs of sweep configurations that differ in exactly one design option."""
    rows = [r for r in src.sweeps(block) if r.get("design")]
    labels = {d["key"]: d["label"] for d in src.designs(block)}
    groups = []
    specs = [
        ("signed", "Signed vs unsigned operands", lambda c: (c["sa"], c["sb"]) == (0, 0), lambda c: (c["sa"], c["sb"]) == (1, 1),
         "unsigned", "signed", ("sa", "sb")),
        ("swap", "Operand swap (narrower operand as multiplier)", lambda c: c.get("AUTO_SWAP") == 1, lambda c: c.get("AUTO_SWAP") == 0,
         "swap on", "swap off", ("AUTO_SWAP",)),
        ("final_adder", "Final adder: carry chain vs LUT ripple", lambda c: c.get("FINAL_ADDER") == 0, lambda c: c.get("FINAL_ADDER") == 1,
         "carry chain", "LUT ripple", ("FINAL_ADDER",)),
        ("arch", "Shift-and-add: RSHIFT vs LSHIFT architecture", lambda c: c.get("ARCH") == 1, lambda c: c.get("ARCH") == 0,
         "RSHIFT", "LSHIFT", ("ARCH",)),
    ]
    for key, title, is_a, is_b, la, lb, vary in specs:
        pairs = []
        for r in rows:
            c = _cfg(r)
            if not is_a(c):
                continue
            for o in rows:
                if o is r or o["design"] != r["design"] or o["sweep_file"] != r["sweep_file"]:
                    continue
                co = _cfg(o)
                if not is_b(co):
                    continue
                same = all(co.get(k) == c.get(k) for k in set(c) | set(co) if k not in vary)
                if same:
                    pa, pb = _point(r), _point(o)
                    pairs.append({"design": r["design"], "label": labels.get(r["design"], r["design"]),
                                  "wa": c["wa"], "wb": c["wb"], "signed": bool(c["sa"] or c["sb"]) if key != "signed" else None,
                                  "a": pa, "b": pb,
                                  "le_change_pct": round(100 * (pb["le"] - pa["le"]) / pa["le"], 1) if pa["le"] and pb["le"] else None,
                                  "fmax_change_pct": round(100 * (pb["fmax_mhz"] - pa["fmax_mhz"]) / pa["fmax_mhz"], 1)
                                  if pa["fmax_mhz"] and pb["fmax_mhz"] else None})
        if pairs:
            pairs.sort(key=lambda x: (x["design"], x["wa"], x["wb"]))
            groups.append({"key": key, "title": title, "a_label": la, "b_label": lb, "pairs": pairs})
    return groups


def delay_overview(block: str) -> list[dict]:
    """Measured propagation delay vs STA per probe (combinational designs)."""
    out = []
    for r in src.delay_results(block):
        out.append({k: r.get(k) for k in ("name", "design", "project", "wa", "wb", "a_signed", "b_signed", "suffix",
                                           "window_core_ns", "logic_delay_ns", "window_50pct_ns", "window_90pct_ns",
                                           "sta_slow_85c_window_ns", "sta_slow_0c_window_ns", "sta_fast_0c_window_ns",
                                           "measured_vs_slow85_pct", "vectors_per_point", "status")})
    return sorted(out, key=lambda r: (r["design"] or "", r["wa"], r["wb"], r["name"]))


def analysis(block: str) -> dict:
    b = src.block_def(block)
    return {"headline": headline(block), "options": options(block), "delay": delay_overview(block),
            "metrics": b.get("metrics"), "default_shown": b.get("default_shown"),
            "nios": src.nios_system() if b.get("software_results") else None}
