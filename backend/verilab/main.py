"""FastAPI application. Run: uvicorn verilab.main:app --reload (from backend/)."""
from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import __version__
from . import envcheck
from .api_data import router as data_router
from .api_env import router as env_router
from .api_jobs import router as jobs_router
from .api_live import router as live_router
from .jobs import manager as job_manager
from .live.fpga import board_state
from .config import FRONTEND_DIST, SOURCE_ROOT, ensure_runtime


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_runtime()
    job_manager.bind_loop(asyncio.get_running_loop())
    if not os.environ.get("VERILAB_SKIP_STARTUP_CHECKS"):
        envcheck.start_slow_checks(deep=True)   # versions + Questa licence, in the background
    yield
    board_state.close_link()                   # stop VeriLab's quartus_stp on shutdown


app = FastAPI(title="VeriLab", version=__version__, lifespan=lifespan)
app.include_router(data_router)
app.include_router(env_router)
app.include_router(jobs_router)
app.include_router(live_router)


@app.get("/api/health")
def health() -> dict:
    return {"app": "VeriLab", "version": __version__, "source_root": str(SOURCE_ROOT),
            "source_found": (SOURCE_ROOT / "README.md").is_file()}


# Production: serve the built frontend from the same origin (npm run build -> frontend/dist).
if FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        f = FRONTEND_DIST / path
        return FileResponse(f if path and f.is_file() else FRONTEND_DIST / "index.html")
