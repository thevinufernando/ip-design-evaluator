"""Board planning (no hardware): build selection and the errors shown before anything runs."""
import pytest

from verilab.jobs import JobError
from verilab.live import board
from verilab.live.numbers import decode, encode, min_width, parse_int


def test_numbers():
    assert parse_int(" -1_000 ") == -1000 and parse_int("0x1f") == 31 and parse_int("-0b101") == -5
    assert min_width(-128, True) == 8 and min_width(128, True) == 9 and min_width(255, False) == 8
    assert decode(encode(-3, 8), 8, True) == -3
    with pytest.raises(ValueError):
        parse_int("1.5")


def test_picks_smallest_fitting_build():
    assert board.plan({"design": "dad", "a": "12", "b": "34"})["build"]["name"] == "dad_8x8_uu"
    p = board.plan({"design": "dad", "a": "-5", "b": "7"})
    assert p["build"]["name"] == "dad_16x16_ss" and p["expected"]["value"] == "-35"
    assert board.plan({"design": "arr", "a": "300", "b": "2"})["build"]["suffix"] is None   # not _ripple


def test_errors_before_queueing():
    cases = [({"design": "dad", "a": "1.5", "b": "2"}, "bad_input"),
             ({"design": "c_sw", "a": "1", "b": "2"}, "bad_design"),
             ({"design": "arr", "a": "1", "b": str(2 ** 130)}, "too_large"),
             ({"design": "r2", "a": "-1", "b": "2"}, "no_build"),
             ({"design": "dad", "a": str(2 ** 127), "b": "3"}, "no_build")]
    for params, code in cases:
        with pytest.raises(JobError) as e:
            board.plan(params)
        assert e.value.code == code, params
        assert e.value.hint or code == "bad_design"


def test_fit_note_is_data_driven():
    with pytest.raises(JobError) as e:
        board.plan({"design": "sa", "a": str(2 ** 127), "b": str(2 ** 100)})
    assert "does not fit" in e.value.hint and "33,023" in e.value.hint


def test_plan_api(client=None):
    from fastapi.testclient import TestClient
    from verilab.main import app
    c = TestClient(app)
    assert c.post("/api/live/board/plan", json={"design": "dad", "a": "3", "b": "4"}).json()["build"]["name"] == "dad_8x8_uu"
    r = c.post("/api/live/board/plan", json={"design": "dad", "a": "x", "b": "4"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_input"
    r = c.post("/api/jobs", json={"kind": "board.multiply", "params": {"design": "r2", "a": "-1", "b": "2"}})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "no_build"
    assert len(c.get("/api/live/board/builds", params={"design": "v2"}).json()["data"]) >= 1
