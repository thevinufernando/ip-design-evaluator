"""Shared hardware state: one board job at a time, and the PIDs of tools VeriLab started
(so the environment check does not report VeriLab's own quartus_stp as 'cable in use')."""
from __future__ import annotations

import threading

BOARD_LOCK = threading.Lock()
_own: set[int] = set()
_job: dict | None = None
_lock = threading.Lock()


def register_pid(pid: int) -> None:
    with _lock:
        _own.add(pid)


def unregister_pid(pid: int) -> None:
    with _lock:
        _own.discard(pid)


def own_pids() -> set[int]:
    with _lock:
        return set(_own)


def set_current_job(job: dict | None) -> None:
    global _job
    with _lock:
        _job = job


def current_job() -> dict | None:
    with _lock:
        return dict(_job) if _job else None
