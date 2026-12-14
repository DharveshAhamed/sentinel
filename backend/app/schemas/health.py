"""Pydantic response schemas for health and system status endpoints."""

from datetime import datetime
from typing import Literal
from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Structured health check response returned by GET /api/health."""

    status: Literal["healthy", "degraded"]
    service: str
    version: str
    environment: str
    database: Literal["connected", "disconnected"]
    database_error: str | None = None
    timestamp: datetime
