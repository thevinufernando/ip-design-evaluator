import time

import pytest
from fastapi.testclient import TestClient

from verilab import hw
from verilab.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:      # runs the lifespan: binds the event loop for job events
        yield c


def wait(client, jid, states=("done", "failed", "cancelled"), timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        j = client.get(f"/api/jobs/{jid}").json()
        if j["state"] in states:
            return j
        time.sleep(0.05)
    raise AssertionError(f"job {jid} stuck in {j['state']}")


def submit(client, kind="selftest.sim", **params):
    r = client.post("/api/jobs", json={"kind": kind, "params": params})
    assert r.status_code == 201, r.text
    return r.json()


def test_selftest_completes(client):
    j = wait(client, submit(client, delay=0.01)["id"])
    assert j["state"] == "done" and j["origin"] == "live" and j["progress"] == 1.0
    assert [s["state"] for s in j["steps"]] == ["done"] * 4
    assert any("VeriLab job engine OK" in ln for ln in j["logs"])


def test_failure_is_structured(client):
    j = wait(client, submit(client, delay=0.01, fail_at="measure")["id"])
    assert j["state"] == "failed" and j["error"]["code"] == "selftest_failure" and j["error"]["hint"]
    assert [s["state"] for s in j["steps"]] == ["done", "done", "failed", "pending"]


def test_cancel_running_and_queued(client):
    a = submit(client, "selftest.board", delay=0.5)
    b = submit(client, "selftest.board", delay=0.01)
    wait(client, a["id"], states=("running",))
    assert hw.BOARD_LOCK.locked() and hw.current_job()["id"] == a["id"]
    assert client.post(f"/api/jobs/{b['id']}/cancel").json()["state"] == "cancelled"
    client.post(f"/api/jobs/{a['id']}/cancel")
    assert wait(client, a["id"])["state"] == "cancelled"
    assert wait(client, b["id"])["state"] == "cancelled"
    time.sleep(0.2)
    assert not hw.BOARD_LOCK.locked()


def test_timeout(client):
    j = wait(client, submit(client, delay=0.5, timeout_s=0.3)["id"])
    assert j["state"] == "failed" and j["error"]["code"] == "timeout"


def test_validation_rejected_before_queue(client):
    r = client.post("/api/jobs", json={"kind": "selftest.sim", "params": {"delay": 99}})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_input"
    assert client.post("/api/jobs", json={"kind": "nope", "params": {}}).status_code == 404


def test_websocket_events(client):
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "hello"
        jid = submit(client, delay=0.01)["id"]
        seen, final = set(), None
        while final is None:
            m = ws.receive_json()
            seen.add(m["type"])
            if m["type"] == "job" and m["data"]["id"] == jid and m["data"]["state"] == "done":
                final = m["data"]
        assert {"job", "progress", "log"} <= seen


def test_step_retry_rewinds_timeline():
    from verilab.jobs import JobKind, manager

    def runner(ctx, p):
        for name in ("a", "b", "a", "b", "c"):
            ctx.step(name)
        return {}
    manager.register(JobKind(kind="test.retry", lane="sim", runner=runner, title=lambda p: "retry", steps=["a", "b", "c"]))
    j = manager.submit("test.retry", {})
    end = time.time() + 10
    while j.state in ("queued", "running") and time.time() < end:
        time.sleep(0.02)
    assert [s["name"] for s in j.steps] == ["a", "b", "c"]
    assert [s["state"] for s in j.steps] == ["done"] * 3 and j.steps[0]["detail"] == "retry"
