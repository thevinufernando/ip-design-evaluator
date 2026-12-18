"""Job endpoints (REST) and the event stream (WebSocket /ws)."""
from __future__ import annotations

import asyncio
import contextlib

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from .jobs import JobError, manager

router = APIRouter(tags=["jobs"])


class JobRequest(BaseModel):
    kind: str
    params: dict = {}


@router.get("/api/jobs/kinds")
def kinds() -> list[dict]:
    return [{"kind": k.kind, "lane": k.lane, "timeout_s": k.timeout_s, "steps": k.steps} for k in manager.kinds.values()]


@router.get("/api/jobs")
def list_jobs(limit: int = 50) -> list[dict]:
    return manager.list(limit)


@router.post("/api/jobs", status_code=201)
def submit(req: JobRequest) -> dict:
    try:
        return manager.submit(req.kind, req.params).snapshot()
    except JobError as e:     # rejected before queueing (bad input, unknown kind)
        raise HTTPException(422 if e.code != "unknown_kind" else 404, e.as_dict()) from e


@router.get("/api/jobs/{jid}")
def get_job(jid: str, logs: bool = True) -> dict:
    job = manager.get(jid)
    if job is None:
        raise HTTPException(404, f"unknown job {jid}")
    return job.snapshot(logs=logs)


@router.post("/api/jobs/{jid}/cancel")
def cancel(jid: str) -> dict:
    try:
        return manager.cancel(jid).snapshot()
    except KeyError:
        raise HTTPException(404, f"unknown job {jid}") from None


@router.post("/api/jobs/{jid}/retry", status_code=201)
def retry(jid: str) -> dict:
    try:
        return manager.retry(jid).snapshot()
    except KeyError:
        raise HTTPException(404, f"unknown job {jid}") from None
    except JobError as e:     # e.g. the board build disappeared since
        raise HTTPException(422, e.as_dict()) from e


@router.websocket("/ws")
async def events(ws: WebSocket) -> None:
    await ws.accept()
    q = manager.subscribe()
    try:
        await ws.send_json({"type": "hello", "data": {"jobs": manager.list()}})

        async def pump() -> None:
            while True:
                await ws.send_json(await q.get())

        async def listen() -> None:          # keeps the socket alive; answers pings, notices disconnects
            while True:
                msg = await ws.receive_json()
                if isinstance(msg, dict) and msg.get("type") == "ping":
                    await ws.send_json({"type": "pong"})

        tasks = [asyncio.create_task(pump()), asyncio.create_task(listen())]
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in pending:
            t.cancel()
        for t in done:
            with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                t.result()
    except WebSocketDisconnect:
        pass
    finally:
        manager.unsubscribe(q)
