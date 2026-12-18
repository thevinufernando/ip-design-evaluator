"""Live-run helpers: what can run where, and a dry-run plan of a live product (no hardware touched).
The runs themselves are jobs: POST /api/jobs {kind: "board.multiply", params: {design, a, b, burst?, build?}}."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .jobs import JobError
from .live import board, nios, sim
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


class SimPlanRequest(BaseModel):
    design: str
    a: str | int
    b: str | int
    wa: int | None = None
    wb: int | None = None
    a_signed: bool | None = None
    b_signed: bool | None = None
    options: dict[str, int] | None = None


@router.post("/sim/plan")
def sim_plan(req: SimPlanRequest) -> dict:
    """Dry run of a Questa simulation: widths, generics and expected product (nothing is run)."""
    try:
        return sim.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/sim/testbench")
def sim_testbench(design: str) -> dict:
    """The VeriLab testbench and the design-project RTL files a simulation of `design` uses."""
    try:
        d = sim._design(design)
        return {"design": design, "testbench": sim.testbench(d),
                "sources": [str(f.relative_to(sim.SOURCE_ROOT)).replace("\\", "/") for f in sim._sources(d)]}
    except JobError as e:
        raise _err(e) from e


class NiosPlanRequest(BaseModel):
    a: str | int
    b: str | int
    signed: bool | None = None
    width: int | None = None
    repeat: int | None = None


@router.post("/nios/plan")
def nios_plan(req: NiosPlanRequest) -> dict:
    """Dry run of a Nios V software product: width, routines and their stored cycle counts."""
    try:
        return nios.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/nios/program")
def nios_program() -> dict:
    """Build status of VeriLab's Nios V program (built on first use, cached in runtime/nios/)."""
    f = nios.NIOS_DIR / "build_info.json"
    return {"built": f.exists(), **(json.loads(f.read_text()) if f.exists() else {}),
            "routines": nios.ROUTINES, "source": str(nios.MAIN_C.name)}
