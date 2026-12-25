"""Pydantic schemas for AI agent structured outputs, workforce tasks, logs, and reports."""

from datetime import datetime
from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field


# --- Structured LLM Output Schemas (validated directly from Ollama JSON) ---


class InvestigationOutput(BaseModel):
    """Structured output produced by the Vulnerability Investigation Agent."""

    is_likely_true_positive: bool
    confidence: Literal["high", "medium", "low"]
    summary: str = Field(min_length=10)
    attack_path: str
    evidence_citations: list[str] = Field(default_factory=list)
    uncertainty_notes: str


class RiskAssessmentOutput(BaseModel):
    """Structured output produced by the Risk Assessment Agent."""

    adjusted_severity: Literal["critical", "high", "medium", "low"]
    risk_score: int = Field(ge=1, le=100)
    priority: Literal["P0", "P1", "P2", "P3"]
    exploitability_rationale: str
    recommended_sla: str


class RemediationOutput(BaseModel):
    """Structured output produced by the Remediation Agent."""

    vulnerability_explanation: str
    proposed_patch: str
    security_improvement: str
    potential_side_effects: str


class SecurityReportOutput(BaseModel):
    """Structured executive report produced by the Reporting Agent."""

    executive_summary: str
    risk_posture: Literal["critical", "elevated", "moderate", "healthy"]
    key_findings_summary: list[str] = Field(default_factory=list)
    recommended_next_steps: list[str] = Field(default_factory=list)


# --- REST API Response Schemas ---


class AgentResponse(BaseModel):
    """Registered AI worker definition."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    agent_type: str
    description: str
    enabled: bool


class AgentTaskResponse(BaseModel):
    """Tracked execution task for an AI agent."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    scan_id: uuid.UUID
    agent_id: uuid.UUID
    agent_name: str | None = None
    agent_type: str | None = None
    task_status: str
    input_data: dict[str, Any] | None
    output_data: dict[str, Any] | None
    started_at: datetime | None
    completed_at: datetime | None


class AgentLogResponse(BaseModel):
    """Audit log entry for a specific agent task."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    task_id: uuid.UUID
    log_level: str
    message: str
    created_at: datetime


class ReportResponse(BaseModel):
    """Persisted security assessment report for a scan."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    scan_id: uuid.UUID
    report_type: str
    report_data: dict[str, Any]
    created_at: datetime


class WorkforceRunResponse(BaseModel):
    """Immediate response returned when a multi-agent workflow is queued."""

    scan_id: uuid.UUID
    status: str
    message: str
