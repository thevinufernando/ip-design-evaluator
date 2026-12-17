from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from verilab.config import SOURCE_ROOT, assert_writable
from verilab.main import app


def test_health():
    r = TestClient(app).get("/api/health")
    assert r.status_code == 200
    assert r.json()["app"] == "VeriLab"


def test_source_is_read_only():
    with pytest.raises(PermissionError):
        assert_writable(SOURCE_ROOT / "multiplier" / "x.txt")
    assert_writable(Path(__file__))
