"""Nios V software runs: planning, the RAM-mailbox contract with verilab_main.c, the GDB script.
Set VERILAB_HW_TESTS=1 to also run one product on the board."""
import os
import re
import struct
import time
from pathlib import Path

import pytest

from verilab.jobs import JobError, manager
from verilab.live import nios


def test_plan_picks_width_and_both_routines():
    p = nios.plan({"a": "123456789", "b": "987654"})
    assert (p["width"], p["signed"], p["routines"]) == (32, False, ["c_u32", "sa_u32"])
    assert p["expected"]["value"] == str(123456789 * 987654)
    p = nios.plan({"a": "-12345", "b": "678"})
    assert (p["width"], p["routines"]) == (16, ["c_s16", "sa_s16"])
    assert p["stored"]["c_s16"]["cal_cycles"] == 18           # stored calibration, read from sw_baseline.csv
    p = nios.plan({"a": str(-(2 ** 127)), "b": "-1"})
    assert p["routines"] == ["c_s128", "sa_s128"]


def test_plan_errors():
    for params, code in [({"a": str(2 ** 128), "b": "1"}, "too_large"), ({"a": "x", "b": "1"}, "bad_input"),
                         ({"a": "300", "b": "1", "width": 8}, "bad_input"), ({"a": "1", "b": "1", "repeat": 99}, "bad_input")]:
        with pytest.raises(JobError) as e:
            nios.plan(params)
        assert e.value.code == code


def test_mailbox_layout_matches_the_c_struct():
    """The Python word offsets must equal the field order of vl_mbox_t in verilab_main.c."""
    c = nios.MAIN_C.read_text()
    body = re.search(r"typedef struct \{(.*?)\} vl_mbox_t;", c, re.S)[1]
    consts = {k: int(v) for k, v in re.findall(r"#define (VL_\w+)\s+(\d+)", c)}
    offs, pos = {}, 0
    body = re.sub(r"/\*.*?\*/", "", body, flags=re.S)                     # drop comments
    for decl in re.findall(r"uint32_t\s+([^;]+);", body):
        for name, dims in re.findall(r"(\w+)((?:\[\w+\])*)", decl):     # 'a[4], b[4]' -> two fields
            n = 1
            for d in re.findall(r"\[(\w+)\]", dims):
                n *= consts[d] if d in consts else int(d)
            offs[name] = pos
            pos += n
    assert offs == {"magic": nios.MB_MAGIC, "status": nios.MB_STATUS, "n_routines": nios.MB_NROUT,
                    "routine": nios.MB_ROUT, "repeat": nios.MB_REPEAT, "a": nios.MB_A, "b": nios.MB_B,
                    "cal": nios.MB_CAL, "cyc": nios.MB_CYC, "p": nios.MB_P}
    assert pos == nios.MB_WORDS
    assert (consts["VL_NCAL"], consts["VL_MAXREP"], consts["VL_MAXROUT"]) == (nios.NCAL, nios.MAXREP, nios.MAXROUT)
    assert int(re.search(r"VL_MAGIC\s+0x([0-9A-Fa-f]+)u", c)[1], 16) == nios.VL_MAGIC


def test_routine_table_matches_the_c_table():
    c = nios.MAIN_C.read_text()
    table = re.search(r"routines\[\] = \{(.*?)\};", c, re.S)[1]
    assert re.findall(r"\b((?:sa|c)_[us]\d+)\b", table) == nios.ROUTINES


def test_request_words_and_script(tmp_path: Path):
    p = nios.plan({"a": str(2 ** 40 + 5), "b": "-3"})              # 64-bit signed
    words = nios._request_words(p)
    assert len(words) == nios.MB_B + 4 - nios.MB_NROUT
    assert words[0] == 2 and nios.ROUTINES[words[1]] == "c_s64" and nios.ROUTINES[words[2]] == "sa_s64"
    assert words[3] == 4 and words[4:6] == [5, 1 << 8] and words[8:10] == [0xFFFFFFFD, 0xFFFFFFFF]
    struct.pack(f"<{len(words)}I", *words)
    s = nios._gdb_script("D:/x/verilab.elf", 1234, 0x560C, tmp_path / "r.bin", tmp_path / "o.bin")
    assert "file D:/x/verilab.elf" in s and "\\" not in s.replace("\\n", "")     # forward slashes only (GDB eats '\')
    assert f"binary 0x{0x560C + 8:x}" in s and "tbreak main" in s and "break verilab_done" in s
    assert "swreset" not in s                                                    # debug reset is not wired


def test_disassembly_normaliser():
    dis = """00000100 <c_u8>:
 100:	0ff57513          	andi	a0,a0,255
 104:	4c4000ef          	jal	5c8 <__mulsi3>

"""
    assert nios._routine_code(dis) == {"c_u8": ["andi a0,a0,255", "jal <__mulsi3>"]}


@pytest.mark.skipif(not os.environ.get("VERILAB_HW_TESTS"), reason="needs the DE0-Nano (set VERILAB_HW_TESTS=1)")
def test_real_nios_run_matches_stored_vector():
    j = manager.submit("nios.multiply", {"a": "0", "b": "0"})          # stored corner vector 0
    end = time.time() + 240
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.2)
    assert j.state == "done", j.error
    for r in j.result["routines"]:
        assert r["match"] and r["stored_same_vector"]["equal"]


def _struct_offsets(c: str) -> tuple[dict, int, dict]:
    body = re.sub(r"/\*.*?\*/", "", re.search(r"typedef struct \{(.*?)\} vl_mbox_t;", c, re.S)[1], flags=re.S)
    consts = {k: int(v) for k, v in re.findall(r"#define (VL_\w+)\s+(\d+)", c)}
    offs, pos = {}, 0
    for decl in re.findall(r"uint32_t\s+([^;]+);", body):
        for name, dims in re.findall(r"(\w+)((?:\[[\w\s*]+\])*)", decl):
            n = 1
            for d in re.findall(r"\[([\w\s*]+)\]", dims):
                for f in d.split("*"):
                    f = f.strip()
                    n *= consts[f] if f in consts else int(f)
            offs[name] = pos
            pos += n
    return offs, pos, consts


def test_matrix_mailbox_and_routine_table_match_the_c_program():
    c = nios.MAT_C.read_text()
    offs, pos, consts = _struct_offsets(c)
    o = nios.MAT_MB
    assert offs == {"magic": o["magic"], "status": o["status"], "n_routines": o["nrout"], "routine": o["rout"], "repeat": o["repeat"],
                    "n": o["n"], "w": o["w"], "sgn": o["sgn"], "a": o["a"], "b": o["b"], "cal": o["cal"], "caln": o["caln"],
                    "cyc": o["cyc"], "c": o["c"]}
    assert pos == o["words"] and consts["VL_MAXE"] == o["maxe"]
    assert int(re.search(r"VL_MAGIC\s+0x([0-9A-Fa-f]+)u", c)[1], 16) == nios.MAT_MAGIC
    opt = re.findall(r"\{ (mm_[us]\d+_\d), (\d), (\d+), ([01]) \}", c)
    naive = re.findall(r"\{ (mmn_[us]\d+), (\d+), ([01]) \}", c)
    assert [x[0] for x in opt] + [x[0] for x in naive] == nios.MAT_ROUTINES
    assert all(f"mm_{'s' if s == '1' else 'u'}{w}_{n}" == nm for nm, n, w, s in opt)


def test_matrix_plan_and_request():
    p = nios.plan_matrix({"n": 3, "a": [["-1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]], "b": [["1", "0", "0"], ["0", "1", "0"], ["0", "0", "1"]]})
    assert (p["w"], p["signed"], p["routines"]) == (8, True, ["mm_s8_3", "mmn_s8_3"])
    assert p["expected"]["c"][0] == ["-1", "2", "3"] and p["stored"]["mm_s8_3"]["cal_cycles"] == 18
    words = nios._mat_request(p)
    assert len(words) == nios.MAT_MB["b"] + nios.MAT_MB["maxe"] - nios.MAT_MB["nrout"]
    assert nios.MAT_ROUTINES[words[1]] == "mm_s8_3" and nios.MAT_ROUTINES[words[2]] == "mmn_s8"
    assert words[4:7] == [3, 8, 1] and words[7] == 0xFF                       # A[0][0] = -1 as an 8-bit pattern
