"""FastAPI application. Run: uvicorn verilab.main:app --reload (from backend/)."""
from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__, envcheck
from .api_data import router as data_router
from .api_env import router as env_router
from .api_jobs import router as jobs_router
from .api_live import router as live_router
from .config import FRONTEND_DIST, SOURCE_ROOT, ensure_runtime
from .errors import CATALOG, CATEGORIES, describe
from .jobs import manager as job_manager
from .live.fpga import board_state

log = logging.getLogger("verilab")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_runtime()
    job_manager.bind_loop(asyncio.get_running_loop())
    if not os.environ.get("VERILAB_SKIP_STARTUP_CHECKS"):
        envcheck.start_slow_checks(deep=True)   # versions + Questa licence, in the background
    yield
    board_state.close_link()                   # stop VeriLab's quartus_stp on shutdown


app = FastAPI(title="VeriLab", version=__version__, lifespan=lifespan)


@app.exception_handler(StarletteHTTPException)
async def _http_error(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Every API error has the same shape: {detail: {code, title, category, message, hint}}."""
    if isinstance(exc.detail, dict):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=exc.headers)
    code = {404: "not_found", 403: "outside_source"}.get(exc.status_code, "internal")
    return JSONResponse({"detail": {**describe(code), "message": str(exc.detail), "data": {}}},
                        status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(Exception)
async def _crash(_req: Request, exc: Exception) -> JSONResponse:
    log.exception("unhandled error")
    return JSONResponse({"detail": {**describe("internal"), "message": f"{type(exc).__name__}: {exc}", "data": {}}},
                        status_code=500)

app.include_router(data_router)
app.include_router(env_router)
app.include_router(jobs_router)
app.include_router(live_router)


@app.get("/api/errors")
def errors() -> dict:
    """The error catalogue: title, category and default hint per code (for the error cards)."""
    return {"categories": CATEGORIES, "errors": {k: describe(k) for k in CATALOG}}


@app.get("/api/health")
def health() -> dict:
    return {"app": "VeriLab", "version": __version__, "source_root": str(SOURCE_ROOT),
            "source_found": (SOURCE_ROOT / "README.md").is_file()}


# Production: serve the built frontend from the same origin (npm run build -> frontend/dist).
if FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        if path == "api" or path.startswith(("api/", "ws")):       # unknown API routes stay JSON 404s
            raise StarletteHTTPException(404, f"no such API route: /{path}")
        f = FRONTEND_DIST / path
        return FileResponse(f if path and f.is_file() else FRONTEND_DIST / "index.html")
