"""Job engine for live work (board, Nios V, Questa).

- Lanes: "board" (board + Nios jobs: one at a time, holds hw.BOARD_LOCK) and "sim" (Questa:
  one at a time, a single licence seat). Each lane is a FIFO queue served by one worker thread.
- A runner is a plain function `runner(ctx, params) -> result dict`, executed in the worker thread.
  It reports through ctx: ctx.step(...), ctx.progress(...), ctx.log(...), ctx.run(cmd) (a killable,
  line-streamed subprocess) and raises JobError(code, message, hint) for expected failures.
- Cancel and timeout are cooperative (ctx.check()) and also kill the running subprocess tree.
- Every change is published as an event to all WebSocket subscribers (asyncio queues fed from the
  worker threads with call_soon_threadsafe). Finished jobs are saved to runtime/jobs/<id>.json.
"""
from __future__ import annotations

import asyncio
import itertools
import json
import queue
import subprocess
import threading
import time
import traceback
import uuid
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from . import hw
from .config import RUNTIME_DIR, assert_writable
from .config import MOCK_BOARD
from .errors import describe
from .tools import NO_WINDOW, tool_env

MAX_JOBS = 200          # kept in memory
_REV = itertools.count(1)
MAX_LOG_LINES = 2000    # per job


class JobError(Exception):
    """Expected failure with a user-facing message and a fix hint."""

    def __init__(self, code: str, message: str, hint: str = "", data: dict | None = None):
        super().__init__(message)
        self.code, self.message, self.data = code, message, data or {}
        self.hint = hint or describe(code)["hint"]

    def as_dict(self) -> dict:
        d = describe(self.code)
        return {"code": self.code, "title": d["title"], "category": d["category"], "message": self.message,
                "hint": self.hint, "data": self.data}


class Cancelled(Exception):
    pass


@dataclass
class JobKind:
    kind: str
    lane: str                                   # "board" | "sim"
    runner: Callable[["JobContext", dict], dict]
    title: Callable[[dict], str]
    timeout_s: float = 300
    validate: Callable[[dict], dict] | None = None   # returns normalised params or raises JobError
    steps: list[str] = field(default_factory=list)   # planned step names (for the UI timeline)


@dataclass
class Job:
    id: str
    kind: str
    lane: str
    title: str
    params: dict
    timeout_s: float
    request: dict = field(default_factory=dict)    # the parameters as submitted (for retry)
    state: str = "queued"          # queued | running | done | failed | cancelled
    created: float = field(default_factory=time.time)
    started: float | None = None
    finished: float | None = None
    progress: float = 0.0
    message: str = ""
    steps: list[dict] = field(default_factory=list)
    result: dict | None = None
    error: dict | None = None
    logs: list[str] = field(default_factory=list)
    cancel_requested: bool = False

    def snapshot(self, logs: bool = False) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k != "logs"}
        d["rev"] = next(_REV)          # later snapshot = higher rev: clients never replace newer state with older
        d["origin"] = "live"
        d["n_logs"] = len(self.logs)
        if logs:
            d["logs"] = list(self.logs)
        return d


class JobContext:
    def __init__(self, mgr: "JobManager", job: Job):
        self.mgr, self.job = mgr, job
        self._proc: subprocess.Popen | None = None
        self.workdir = assert_writable(RUNTIME_DIR / "jobs" / job.id)

    # ---- reporting
    def check(self) -> None:
        j = self.job
        if j.cancel_requested:
            raise Cancelled()
        if j.started and time.time() - j.started > j.timeout_s:
            raise JobError("timeout", f"Job exceeded its time limit of {j.timeout_s:.0f} s",
                           "The tool or board did not respond in time; check the board connection and retry")

    def step(self, name: str, detail: str = "") -> None:
        """Finish the running step and start `name`."""
        self.check()
        now = time.time()
        for s in self.job.steps:
            if s["state"] == "running":
                s.update(state="done", ended=now)
        steps = self.job.steps
        idx = next((i for i, s in enumerate(steps) if s["name"] == name), None)
        if idx is None:
            steps.append({"name": name, "state": "running", "started": now, "ended": None, "detail": detail})
        else:
            if steps[idx]["state"] != "pending":     # a retry: rewind the timeline to this step
                for s in steps[idx + 1:]:
                    s.update(state="pending", started=None, ended=None, detail="")
                detail = f"{detail} (retry)" if detail else "retry"
            steps[idx].update(state="running", started=now, ended=None, detail=detail)
        self.job.message = detail or name
        self.mgr._emit("job", self.job.snapshot())

    def detail(self, text: str) -> None:
        """Set the detail text of the running step."""
        for st in self.job.steps:
            if st["state"] == "running":
                st["detail"] = text
        self.job.message = text
        self.mgr._emit("job", self.job.snapshot())

    def skip(self, name: str, why: str = "") -> None:
        """Mark a planned (pending) step as skipped."""
        for st in self.job.steps:
            if st["name"] == name and st["state"] == "pending":
                st.update(state="skipped", detail=why)
        self.mgr._emit("job", self.job.snapshot())

    def progress(self, frac: float, message: str | None = None) -> None:
        self.check()
        self.job.progress = max(0.0, min(1.0, frac))
        if message is not None:
            self.job.message = message
        self.mgr._emit("progress", {"id": self.job.id, "progress": self.job.progress, "message": self.job.message})

    def log(self, line: str) -> None:
        line = line.rstrip("\r\n")
        logs = self.job.logs
        logs.append(line)
        if len(logs) > MAX_LOG_LINES:
            del logs[: len(logs) - MAX_LOG_LINES]
        self.mgr._emit("log", {"id": self.job.id, "line": line})

    def sleep(self, seconds: float) -> None:
        end = time.time() + seconds
        while (rem := end - time.time()) > 0:
            self.check()
            time.sleep(min(0.1, rem))

    # ---- subprocess
    def run(self, cmd: list[str | Path], cwd: Path | None = None, timeout: float | None = None,
            on_line: Callable[[str], None] | None = None, env: dict | None = None) -> tuple[int, str]:
        """Run a tool, streaming its output into the job log. Killed on cancel/timeout."""
        self.check()
        cwd = cwd or self.workdir
        cwd.mkdir(parents=True, exist_ok=True)
        self.log("$ " + " ".join(str(c) for c in cmd))
        try:
            p = subprocess.Popen([str(c) for c in cmd], cwd=cwd, env=env or tool_env(), stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, encoding="utf-8",
                                 errors="replace", creationflags=NO_WINDOW)
        except OSError as e:
            raise JobError("tool_missing", f"Could not start {Path(str(cmd[0])).name}: {e}",
                           "Check the tool installation in the environment panel") from e
        self._proc = p
        hw.register_pid(p.pid)
        lines: list[str] = []
        q: queue.Queue[str | None] = queue.Queue()

        def reader() -> None:
            assert p.stdout is not None
            for ln in p.stdout:
                q.put(ln)
            q.put(None)

        threading.Thread(target=reader, daemon=True).start()
        t_end = time.time() + timeout if timeout else None
        try:
            while True:
                try:
                    ln = q.get(timeout=0.1)
                except queue.Empty:
                    ln = ""
                if ln is None:
                    break
                if ln:
                    lines.append(ln)
                    self.log(ln)
                    if on_line:
                        on_line(ln.rstrip("\r\n"))
                if t_end and time.time() > t_end:
                    raise JobError("timeout", f"{Path(str(cmd[0])).name} took longer than {timeout:.0f} s")
                self.check()
            p.wait()
            return p.returncode, "".join(lines)
        except BaseException:
            self.kill()
            raise
        finally:
            hw.unregister_pid(p.pid)
            self._proc = None

    def kill(self) -> None:
        p = self._proc
        if p and p.poll() is None:
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)


class JobManager:
    def __init__(self) -> None:
        self.kinds: dict[str, JobKind] = {}
        self.jobs: OrderedDict[str, Job] = OrderedDict()
        self._queues: dict[str, queue.Queue[str]] = {}
        self._workers: dict[str, threading.Thread] = {}
        self._ctx: dict[str, JobContext] = {}
        self._lock = threading.Lock()
        self._subs: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    # ---- registration / lifecycle
    def register(self, kind: JobKind) -> None:
        self.kinds[kind.kind] = kind

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def _worker(self, lane: str) -> None:
        q = self._queues[lane]
        while True:
            jid = q.get()
            job = self.jobs.get(jid)
            if job is None or job.state != "queued":
                continue
            if lane == "board":
                with hw.BOARD_LOCK:
                    hw.set_current_job({"id": job.id, "title": job.title, "kind": job.kind})
                    try:
                        self._execute(job)
                    finally:
                        hw.set_current_job(None)
            else:
                self._execute(job)

    def _ensure_worker(self, lane: str) -> None:
        with self._lock:
            if lane not in self._queues:
                self._queues[lane] = queue.Queue()
            w = self._workers.get(lane)
            if w is None or not w.is_alive():
                w = threading.Thread(target=self._worker, args=(lane,), daemon=True, name=f"verilab-lane-{lane}")
                self._workers[lane] = w
                w.start()

    # ---- public API
    def submit(self, kind: str, params: dict) -> Job:
        k = self.kinds.get(kind)
        if k is None:
            raise JobError("unknown_kind", f"Unknown job kind '{kind}'")
        request = dict(params)
        if k.validate:
            params = k.validate(params)          # raises JobError on bad input (before queueing)
        job = Job(id=uuid.uuid4().hex[:12], kind=kind, lane=k.lane, title=k.title(params), params=params, request=request,
                  timeout_s=float(params.get("timeout_s") or k.timeout_s),
                  steps=[{"name": s, "state": "pending", "started": None, "ended": None, "detail": ""} for s in k.steps])
        with self._lock:
            self.jobs[job.id] = job
            while len(self.jobs) > MAX_JOBS:
                old_id, old = next(iter(self.jobs.items()))
                if old.state in ("queued", "running"):
                    break
                self.jobs.pop(old_id)
        self._ensure_worker(k.lane)
        ahead = sum(1 for j in self.jobs.values() if j.lane == k.lane and j.state in ("queued", "running") and j.id != job.id)
        job.message = f"queued ({ahead} ahead)" if ahead else "queued"
        self._emit("job", job.snapshot())
        self._queues[k.lane].put(job.id)
        return job

    def cancel(self, jid: str) -> Job:
        job = self.jobs.get(jid)
        if job is None:
            raise KeyError(jid)
        if job.state == "queued":
            job.cancel_requested = True
            self._finish(job, "cancelled", message="cancelled before start")
        elif job.state == "running":
            job.cancel_requested = True
            job.message = "cancelling…"
            ctx = self._ctx.get(jid)
            if ctx:
                ctx.kill()
            self._emit("job", job.snapshot())
        return job

    def retry(self, jid: str) -> Job:
        """Submit a finished job again with the parameters it was submitted with."""
        job = self.jobs.get(jid)
        if job is None:
            raise KeyError(jid)
        return self.submit(job.kind, dict(job.request))

    def list(self, limit: int = 50) -> list[dict]:
        return [j.snapshot() for j in list(self.jobs.values())[-limit:]][::-1]

    def get(self, jid: str) -> Job | None:
        return self.jobs.get(jid)

    # ---- execution
    def _execute(self, job: Job) -> None:
        kind = self.kinds[job.kind]
        ctx = JobContext(self, job)
        self._ctx[job.id] = ctx
        job.state, job.started, job.message = "running", time.time(), "starting"
        self._emit("job", job.snapshot())
        try:
            result = kind.runner(ctx, job.params)
            if MOCK_BOARD and kind.lane == "board" and isinstance(result, dict):
                result["mock"] = True                    # emulated run (live/mockboard.py): shown as MOCK, not LIVE
            ctx.check()
            job.result = result
            job.progress = 1.0
            self._finish(job, "done", message="done")
        except Cancelled:
            self._finish(job, "cancelled", message="cancelled")
        except JobError as e:
            job.error = e.as_dict()
            self._finish(job, "failed", message=e.message)
        except Exception as e:  # noqa: BLE001 - a runner bug must not kill the lane
            job.error = JobError("internal", f"{type(e).__name__}: {e}",
                                 "This is a VeriLab bug; the job log has the traceback").as_dict()
            ctx.log(traceback.format_exc())
            self._finish(job, "failed", message=job.error["message"])
        finally:
            self._ctx.pop(job.id, None)

    def _finish(self, job: Job, state: str, message: str) -> None:
        now = time.time()
        for s in job.steps:
            if s["state"] == "running":
                s.update(state="done" if state == "done" else state if state == "cancelled" else "failed", ended=now)
        job.state, job.finished, job.message = state, now, message
        self._emit("job", job.snapshot())
        self._save(job)

    def _save(self, job: Job) -> None:
        try:
            d = assert_writable(RUNTIME_DIR / "jobs")
            d.mkdir(parents=True, exist_ok=True)
            (d / f"{job.id}.json").write_text(json.dumps(job.snapshot(logs=True), indent=1, default=str), encoding="utf-8")
        except OSError:
            pass

    # ---- events
    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=5000)
        self._subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subs.discard(q)

    def _emit(self, type_: str, data: dict) -> None:
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        msg = {"type": type_, "data": data, "t": time.time()}
        for q in list(self._subs):
            loop.call_soon_threadsafe(_put, q, msg)


def _put(q: asyncio.Queue, msg: dict) -> None:
    try:
        q.put_nowait(msg)
    except asyncio.QueueFull:    # a stalled client: drop it rather than grow without bound
        pass


manager = JobManager()


# --------------------------------------------------------------------------- built-in self-test job
def _selftest(ctx: JobContext, params: dict) -> dict:
    """Exercises the engine without hardware: steps, progress, logs, a subprocess, optional failure."""
    steps = ["prepare", "run tool", "measure", "check"]
    for i, name in enumerate(steps):
        ctx.step(name, f"self-test {name}")
        if name == "run tool":
            code, _ = ctx.run(["cmd", "/c", "echo", "VeriLab job engine OK"], timeout=20)
            if code != 0:
                raise JobError("tool_failed", "echo failed")
        for k in range(5):
            ctx.sleep(float(params.get("delay", 0.2)))
            ctx.progress((i + (k + 1) / 5) / len(steps))
        ctx.log(f"{name}: ok")
        if params.get("fail_at") == name:
            raise JobError("selftest_failure", f"Requested failure at '{name}'", "This is a test of the error card")
    return {"ok": True, "steps": len(steps)}


def _selftest_validate(p: dict) -> dict:
    delay = float(p.get("delay", 0.2))
    if not 0 <= delay <= 5:
        raise JobError("bad_input", "delay must be between 0 and 5 s")
    return {"delay": delay, "fail_at": p.get("fail_at"), "lane": p.get("lane", "sim"),
            "timeout_s": p.get("timeout_s")}


for _lane in ("sim", "board"):
    manager.register(JobKind(kind=f"selftest.{_lane}", lane=_lane, runner=_selftest, validate=_selftest_validate,
                             title=lambda p, _l=_lane: f"Self-test ({_l} lane)", timeout_s=60,
                             steps=["prepare", "run tool", "measure", "check"]))
