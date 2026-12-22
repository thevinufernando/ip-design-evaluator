"""Live-run helpers: what can run where, and a dry-run plan of a live product (no hardware touched).
The runs themselves are jobs: POST /api/jobs {kind: "board.multiply", params: {design, a, b, burst?, build?}}."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .jobs import JobError
from .live import board, matrix, nios, race, reference, sim
from .live.fpga import board_state

router = APIRouter(prefix="/api/live", tags=["live"])


class PlanRequest(BaseModel):
    design: str
    block: str = "multiplier"
    a: str | int
    b: str | int
    build: str | None = None


def _err(e: JobError) -> HTTPException:
    return HTTPException(422, e.as_dict())


@router.get("/board/builds")
def builds(design: str, block: str = "multiplier") -> dict:
    try:
        return {"origin": "stored", "design": design, "block": block, "data": board.runnable_builds(design, block)}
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
    block: str = "multiplier"
    a: str | int
    b: str | int
    wa: int | None = None
    wb: int | None = None
    a_signed: bool | None = None
    b_signed: bool | None = None
    signed: bool | None = None           # divider: one SIGNED for both operands
    wn: int | None = None
    wd: int | None = None
    options: dict[str, int] | None = None


@router.post("/sim/plan")
def sim_plan(req: SimPlanRequest) -> dict:
    """Dry run of a Questa simulation: widths, generics and expected product (nothing is run)."""
    try:
        return sim.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/sim/testbench")
def sim_testbench(design: str, block: str = "multiplier") -> dict:
    """The VeriLab testbench and the design-project RTL files a simulation of `design` uses."""
    try:
        d = sim._design(design, block)
        return {"design": design, "block": block, "testbench": sim.testbench(d, block),
                "sources": [str(f.relative_to(sim.SOURCE_ROOT)).replace("\\", "/") for f in sim._sources(d)]}
    except JobError as e:
        raise _err(e) from e


class NiosPlanRequest(BaseModel):
    a: str | int
    b: str | int
    block: str = "multiplier"
    signed: bool | None = None
    width: int | None = None
    repeat: int | None = None


@router.post("/nios/plan")
def nios_plan(req: NiosPlanRequest) -> dict:
    """Dry run of a Nios V software run: width, routines and their stored cycle counts."""
    try:
        return nios.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/nios/program")
def nios_program(block: str = "multiplier") -> dict:
    """Build status of VeriLab's Nios V program of a block (built on first use, cached in runtime/nios/<bench>/)."""
    try:
        f = nios._paths(block)["out"] / "build_info.json"
        return {"built": f.exists(), **(json.loads(f.read_text()) if f.exists() else {}),
                "routines": nios.routines(block), "source": str(nios.MAIN_C.name)}
    except JobError as e:
        raise _err(e) from e


class DivideRequest(BaseModel):
    a: str | int
    b: str | int
    signed: bool | None = None
    wn: int | None = None
    wd: int | None = None


class MatrixRequest(BaseModel):
    size: int
    a: list[list[str | int]]
    b: list[list[str | int]]
    element_width: int = 8
    signed: bool = True


@router.post("/divider/check")
def divider_check(req: DivideRequest) -> dict:
    """Input check + Python reference quotient/remainder with the dividers' RISC-V rules."""
    try:
        return reference.divide(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.post("/matrix/check")
def matrix_check(req: MatrixRequest) -> dict:
    """Input check (per cell) + Python reference product (the matrix multiplier is not built yet)."""
    try:
        return reference.matrix(req.model_dump())
    except JobError as e:
        raise _err(e) from e


class RaceRequest(BaseModel):
    block: str = "multiplier"
    a: str | int
    b: str | int
    designs: list[str] = []
    targets: list[str] = ["board"]
    burst: bool = False


@router.post("/race/plan")
def race_plan(req: RaceRequest) -> dict:
    """Plan of a race: per design and target the live run or the reason it cannot run, with the
    stored reference latency at the operand width."""
    try:
        return race.plan(req.model_dump())
    except JobError as e:
        raise _err(e) from e


# --------------------------------------------------------------------------- matrix multiplier
class MatrixRunRequest(BaseModel):
    n: int
    a: list[list[str | int]]
    b: list[list[str | int]]
    design: str | None = None
    signed: bool | None = None
    width: int | None = None
    designs: list[str] = []
    targets: list[str] = ["board"]
    burst: bool = False


@router.get("/matrix/board/builds")
def matrix_builds(design: str) -> dict:
    try:
        return {"origin": "stored", "design": design, "block": "matrix", "data": matrix.runnable_builds(design)}
    except JobError as e:
        raise _err(e) from e


@router.post("/matrix/{target}/plan")
def matrix_plan(target: str, req: MatrixRunRequest) -> dict:
    """Dry run of a matrix product on the board, in Questa, on the Nios V, or a race of several designs."""
    fn = {"board": matrix.board_plan, "sim": matrix.sim_plan, "nios": nios.plan_matrix, "race": race.plan_matrix}.get(target)
    if fn is None:
        raise HTTPException(404, {"code": "not_found", "message": f"unknown target '{target}'"})
    try:
        return fn(req.model_dump())
    except JobError as e:
        raise _err(e) from e


@router.get("/matrix/testbench")
def matrix_testbench(design: str) -> dict:
    try:
        d = matrix._design(design)
        return {"design": design, "block": "matrix", "testbench": matrix.testbench(d),
                "sources": [str(f.relative_to(sim.SOURCE_ROOT)).replace("\\", "/") for f in sim._sources(d)]}
    except JobError as e:
        raise _err(e) from e
