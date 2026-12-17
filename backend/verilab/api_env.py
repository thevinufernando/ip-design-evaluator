"""Environment status endpoints (polled by the header status lights)."""
from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter

from . import envcheck

router = APIRouter(prefix="/api/env", tags=["environment"])


@router.get("")
def env_status() -> dict:
    return envcheck.status()


@router.get("/board")
def board() -> dict:
    return asdict(envcheck.board_check())


@router.post("/recheck")
def recheck(deep: bool = True) -> dict:
    """Re-run the slow checks (tool versions and, with deep, the Questa licence test run)."""
    started = envcheck.start_slow_checks(deep=deep)
    envcheck.board_check(max_age=0)
    return {"started": started, **envcheck.status()}
