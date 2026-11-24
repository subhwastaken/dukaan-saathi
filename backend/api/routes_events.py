"""
Server-Sent Events (SSE) manager for live real-time updates to Next.js dashboard.
Emits order updates, BAND messages, payment confirmations, and Soundbox speech alerts.
"""
import asyncio
import json
from typing import AsyncGenerator
from fastapi import APIRouter
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/api/events", tags=["Events"])

class SSEEventManager:
    def __init__(self):
        self._subscribers: list[asyncio.Queue] = []

    async def subscribe(self) -> asyncio.Queue:
        q = asyncio.Queue()
        self._subscribers.append(q)
        return q

    def unsubscribe(self, q: asyncio.Queue):
        if q in self._subscribers:
            self._subscribers.remove(q)

    async def broadcast(self, event_type: str, data: dict):
        msg = f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
        for q in list(self._subscribers):
            try:
                await q.put(msg)
            except Exception:
                pass

event_manager = SSEEventManager()

@router.get("/stream")
async def event_stream():
    """SSE endpoint for Next.js dashboard."""
    async def generator() -> AsyncGenerator[str, None]:
        q = await event_manager.subscribe()
        try:
            # Send initial keepalive
            yield "event: connected\ndata: {\"status\":\"ok\"}\n\n"
            while True:
                data = await q.get()
                yield data
        except asyncio.CancelledError:
            pass
        finally:
            event_manager.unsubscribe(q)

    return StreamingResponse(generator(), media_type="text/event-stream")
