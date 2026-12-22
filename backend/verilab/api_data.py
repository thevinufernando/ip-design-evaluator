"""REST endpoints for the STORED (pre-computed) results. Every response states its provenance."""
from __future__ import annotations

import mimetypes

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from .data import analysis as an
from .data import explain as ex
from .data import source as src
from .data.files import SourceFileMissing

router = APIRouter(prefix="/api", tags=["stored"])


def _stored(data, **extra) -> dict:
    meta = src.source_meta()
    return {"origin": "stored", "commit": meta["commit_short"], "commit_date": meta["commit_date"], **extra, "data": data}


def _call(fn, *args, **kw):
    try:
        return fn(*args, **kw)
    except src.NotFound as e:
        raise HTTPException(404, str(e)) from e
    except SourceFileMissing as e:
        raise HTTPException(404, f"source file missing: {e}") from e
    except PermissionError as e:
        raise HTTPException(403, str(e)) from e


@router.get("/meta")
def meta() -> dict:
    reg = src.registry()
    return {"source": src.source_meta(), "device": reg["device"]}


@router.get("/blocks")
def blocks() -> dict:
    return _stored(src.blocks())


@router.get("/blocks/{block}/designs")
def designs(block: str) -> dict:
    return _stored(_call(src.designs, block))


@router.get("/blocks/{block}/summary")
def summary(block: str) -> dict:
    return _stored(_call(src.summary, block), source=_call(src.block_def, block)["summary"])


@router.get("/blocks/{block}/sweeps")
def sweeps(block: str, project: str | None = None) -> dict:
    return _stored(_call(src.sweeps, block, project))


@router.get("/blocks/{block}/board")
def board(block: str, project: str | None = None) -> dict:
    return _stored(_call(src.board_results, block, project))


@router.get("/blocks/{block}/board/{name}")
def board_record(block: str, name: str, project: str | None = None) -> dict:
    return _stored(_call(src.board_record, block, name, project))


@router.get("/blocks/{block}/delay")
def delay(block: str, project: str | None = None) -> dict:
    return _stored(_call(src.delay_results, block, project))


@router.get("/blocks/{block}/delay/{name}")
def delay_curve(block: str, name: str, project: str | None = None) -> dict:
    """Settling curve of one delay probe; `project` is needed when the name exists in several projects."""
    return _stored(_call(src.delay_curve, block, name, project))


@router.get("/blocks/{block}/sim")
def sim(block: str, project: str | None = None) -> dict:
    return _stored(_call(src.sim_results, block, project))


@router.get("/blocks/{block}/builds")
def builds(block: str) -> dict:
    return _stored(_call(src.builds, block))


@router.get("/blocks/{block}/verification")
def verification(block: str) -> dict:
    return _stored(_call(src.verification, block))


@router.get("/blocks/{block}/analysis")
def analysis(block: str) -> dict:
    """Derived facts (fastest, smallest, no-fit, dominated, SW vs HW, STA vs measured), option
    comparisons from the sweeps and the delay overview, all computed from the stored results."""
    return _stored(_call(an.analysis, block))


@router.get("/blocks/{block}/designs/{key}/explain")
def explain(block: str, key: str) -> dict:
    """How a design works: its report sections, RTL/C files and the RTL header comment (design project text)."""
    return _stored(_call(ex.explain, block, key))


@router.get("/tree-schedule")
def tree_schedule(w: int = 8, wq: int | None = None, tree: str = "dadda", signed: bool = False) -> dict:
    """Wallace / Dadda reduction schedule from the design project's tree_schedule.py model."""
    return _stored(_call(ex.tree_schedule, w, wq or w, tree, signed))


@router.get("/blocks/{block}/figures")
def figures(block: str) -> dict:
    return _stored(_call(src.figures, block))


@router.get("/software/baseline")
def software_baseline(block: str = "multiplier") -> dict:
    return _stored(_call(src.software_baseline, block))


@router.get("/software/raw")
def software_raw(name: str | None = None, block: str = "multiplier") -> dict:
    return _stored(_call(src.software_raw, name, block))


@router.get("/software/vs-hw")
def software_vs_hw(block: str = "multiplier") -> dict:
    return _stored(_call(src.software_vs_hw, block))


@router.get("/software/system")
def software_system() -> dict:
    return _stored(_call(src.nios_system))


@router.get("/reports")
def reports() -> dict:
    return _stored(src.reports())


@router.get("/reports/{report_id}")
def report(report_id: str) -> dict:
    return _stored(_call(src.report, report_id))


@router.get("/document")
def document(path: str = Query(..., description="markdown file relative to the source project")) -> dict:
    """A markdown document of the design project by path (links between reports)."""
    return _stored(_call(src.document, path))


@router.get("/source-file")
def source_file(path: str = Query(..., description="path relative to the source project")) -> FileResponse:
    f = _call(src.source_file, path)
    media = mimetypes.guess_type(f.name)[0] or "text/plain"
    if f.suffix.lower() in {".sv", ".svh", ".v", ".c", ".h", ".tcl", ".sdc", ".py", ".md"}:
        media = "text/plain; charset=utf-8"
    return FileResponse(f, media_type=media)
