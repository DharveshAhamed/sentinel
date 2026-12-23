"""Pydantic schemas for security scans and normalized vulnerability findings."""

from datetime import datetime
from typing import Any
import uuid

from pydantic import BaseModel, ConfigDict


class CreateScanRequest(BaseModel):
    """Payload to start a security scan on a connected repository."""

    repository_id: uuid.UUID
    branch: str | None = None


class VulnerabilityResponse(BaseModel):
    """Normalized vulnerability finding stored in PostgreSQL."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    scan_id: uuid.UUID
    rule_id: str
    title: str
    description: str
    severity: str
    affected_file: str
    line_number: int | None
    evidence: dict[str, Any] | None
    confidence: str
    status: str


class ScanResponse(BaseModel):
    """Security scan summary record."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    repository_id: uuid.UUID
    repository_name: str | None = None
    commit_sha: str
    branch: str
    status: str
    started_at: datetime | None
    completed_at: datetime | None
    findings_count: int = 0
    critical_count: int = 0
    high_count: int = 0
    medium_count: int = 0
    low_count: int = 0
