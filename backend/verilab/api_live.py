"""Live-run helpers: what can run where, and a dry-run plan of a live product (no hardware touched).
The runs themselves are jobs: POST /api/jobs {kind: "board.multiply", params: {design, a, b, burst?, build?}}."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .jobs import JobError
from .live import board
from .live.fpga import board_state

router = APIRouter(prefix="/api/live", tags=["live"])


class PlanRequest(BaseModel):
    design: str
    a: str | int
    b: str | int
    build: str | None = None


def _err(e: JobError) -> HTTPException:
    return HTTPException(422, {"code": e.code, "message": e.message, "hint": e.hint, "data": e.data})


@router.get("/board/builds")
def builds(design: str) -> dict:
    try:
        return {"origin": "stored", "design": design, "data": board.runnable_builds(design)}
    except JobError as e:
        raise _err(e) from e


@router.post("/board/plan")
def plan(req: PlanRequest) -> dict:
    try:
        return board.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/board/state")
def state() -> dict:
    return board_state.info()
