"""Pydantic schemas for remediation proposals, versions, and human approvals."""

from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field


class ApprovalDecisionRequest(BaseModel):
    """Explicit developer decision on a remediation proposal."""

    decision: Literal["approved", "rejected"]


class ApprovalRecordResponse(BaseModel):
    """Immutable audit record of a developer's approval or rejection."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    remediation_id: uuid.UUID
    user_id: uuid.UUID
    user_name: str | None = None
    decision: str
    approved_at: datetime


class RemediationProposalResponse(BaseModel):
    """Remediation proposal enriched with vulnerability context and approval history."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    vulnerability_id: uuid.UUID
    vulnerability_title: str
    vulnerability_severity: str
    affected_file: str
    line_number: int | None
    original_code: str
    proposed_patch: str
    explanation: str
    status: str
    version_number: int = Field(ge=1)
    created_at: datetime
    approvals: list[ApprovalRecordResponse] = Field(default_factory=list)
