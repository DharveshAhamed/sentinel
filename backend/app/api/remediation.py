"""Remediation proposal generation, version listing, human approval, and validation routes."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.remediator import propose_remediation
from app.agents.tester import validate_remediation
from app.core.permissions import get_current_user, require_organization_membership
from app.db.session import get_db
from app.models.auth import OrganizationMember, User
from app.models.remediation import Approval, RemediationProposal, ValidationResult
from app.models.repository import Repository, Scan, Vulnerability
from app.schemas.remediation import (
    ApprovalDecisionRequest,
    ApprovalRecordResponse,
    RemediationProposalResponse,
    ValidationResultResponse,
)

router = APIRouter(prefix="/api/remediation", tags=["Remediation & Approvals"])


def _extract_original_code(vuln: Vulnerability) -> str:
    """Safely extract original code context from redacted scanner evidence."""
    evidence = vuln.evidence or {}
    snippet = evidence.get("code_snippet")
    if isinstance(snippet, str) and snippet.strip():
        return snippet.strip()
    redacted = evidence.get("redacted_match")
    if isinstance(redacted, str) and redacted.strip():
        return f"# Secret redacted for safety\n{redacted}"
    pkg = evidence.get("package")
    ver = evidence.get("version")
    if isinstance(pkg, str):
        return f"{pkg}=={ver}" if ver else pkg
    return f"# No inline snippet captured for {vuln.affected_file}"


def _build_remediation_response(
    proposal: RemediationProposal,
    vuln: Vulnerability,
    db: Session,
) -> RemediationProposalResponse:
    """Assemble a RemediationProposalResponse with version number, approvals, and validations."""
    all_ids = list(
        db.execute(
            select(RemediationProposal.id)
            .where(RemediationProposal.vulnerability_id == vuln.id)
            .order_by(RemediationProposal.created_at.asc())
        ).scalars().all()
    )
    version_num = all_ids.index(proposal.id) + 1 if proposal.id in all_ids else 1

    approval_rows = db.execute(
        select(Approval, User.name)
        .join(User, User.id == Approval.user_id)
        .where(Approval.remediation_id == proposal.id)
        .order_by(Approval.approved_at.desc())
    ).all()
    approvals = [
        ApprovalRecordResponse(
            id=appr.id,
            remediation_id=appr.remediation_id,
            user_id=appr.user_id,
            user_name=user_name,
            decision=appr.decision,
            approved_at=appr.approved_at,
        )
        for appr, user_name in approval_rows
    ]

    validation_rows = list(
        db.execute(
            select(ValidationResult)
            .where(ValidationResult.remediation_id == proposal.id)
            .order_by(ValidationResult.created_at.desc())
        ).scalars().all()
    )
    validations = [
        ValidationResultResponse.model_validate(v) for v in validation_rows
    ]

    return RemediationProposalResponse(
        id=proposal.id,
        vulnerability_id=vuln.id,
        vulnerability_title=vuln.title,
        vulnerability_severity=vuln.severity,
        affected_file=vuln.affected_file,
        line_number=vuln.line_number,
        original_code=_extract_original_code(vuln),
        proposed_patch=proposal.proposed_patch,
        explanation=proposal.explanation,
        status=proposal.status,
        version_number=version_num,
        created_at=proposal.created_at,
        approvals=approvals,
        validations=validations,
    )


def _get_authorized_vulnerability(
    vulnerability_id: uuid.UUID,
    current_user: User,
    db: Session,
) -> Vulnerability:
    vuln = db.get(Vulnerability, vulnerability_id)
    if vuln is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vulnerability not found.",
        )
    scan = db.get(Scan, vuln.scan_id)
    repo = db.get(Repository, scan.repository_id) if scan else None
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found.",
        )
    require_organization_membership(repo.organization_id, current_user, db)
    return vuln


@router.get("", response_model=list[RemediationProposalResponse])
def list_remediations(
    status_filter: str | None = Query(default=None, alias="status"),
    vulnerability_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RemediationProposalResponse]:
    """List remediation proposals across the user's organizations."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(RemediationProposal, Vulnerability)
        .join(Vulnerability, Vulnerability.id == RemediationProposal.vulnerability_id)
        .join(Scan, Scan.id == Vulnerability.scan_id)
        .join(Repository, Repository.id == Scan.repository_id)
        .where(Repository.organization_id.in_(org_ids_stmt))
    )
    if status_filter:
        stmt = stmt.where(RemediationProposal.status == status_filter.lower())
    if vulnerability_id:
        stmt = stmt.where(RemediationProposal.vulnerability_id == vulnerability_id)

    stmt = stmt.order_by(RemediationProposal.created_at.desc()).limit(100)
    rows = db.execute(stmt).all()
    return [_build_remediation_response(prop, vuln, db) for prop, vuln in rows]


@router.get("/{remediation_id}", response_model=RemediationProposalResponse)
def get_remediation(
    remediation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RemediationProposalResponse:
    """Return a single remediation proposal with its approval and validation history."""
    proposal = db.get(RemediationProposal, remediation_id)
    if proposal is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Remediation proposal not found.",
        )
    vuln = _get_authorized_vulnerability(proposal.vulnerability_id, current_user, db)
    return _build_remediation_response(proposal, vuln, db)


@router.post(
    "/{vulnerability_id}/propose",
    response_model=RemediationProposalResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_remediation_proposal(
    vulnerability_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RemediationProposalResponse:
    """Generate a new remediation proposal version for a vulnerability using qwen3:8b."""
    vuln = _get_authorized_vulnerability(vulnerability_id, current_user, db)

    finding_dict = {
        "id": str(vuln.id),
        "rule_id": vuln.rule_id,
        "title": vuln.title,
        "description": vuln.description,
        "severity": vuln.severity,
        "affected_file": vuln.affected_file,
        "line_number": vuln.line_number,
        "confidence": vuln.confidence,
        "evidence": vuln.evidence,
    }
    output = propose_remediation(
        finding=finding_dict,
        investigation={"note": "On-demand remediation requested by developer."},
        risk={"severity": vuln.severity},
    )

    proposal = RemediationProposal(
        vulnerability_id=vuln.id,
        proposed_patch=output.proposed_patch,
        explanation=(
            f"{output.vulnerability_explanation}\n\n"
            f"Security improvement: {output.security_improvement}\n\n"
            f"Potential side effects: {output.potential_side_effects}"
        ),
        status="pending",
    )
    db.add(proposal)
    db.commit()
    db.refresh(proposal)
    return _build_remediation_response(proposal, vuln, db)


@router.post("/{remediation_id}/approve", response_model=RemediationProposalResponse)
def decide_remediation(
    remediation_id: uuid.UUID,
    payload: ApprovalDecisionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RemediationProposalResponse:
    """Record explicit developer approval or rejection for a remediation proposal."""
    proposal = db.get(RemediationProposal, remediation_id)
    if proposal is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Remediation proposal not found.",
        )
    vuln = _get_authorized_vulnerability(proposal.vulnerability_id, current_user, db)

    approval = Approval(
        remediation_id=proposal.id,
        user_id=current_user.id,
        decision=payload.decision,
    )
    db.add(approval)

    proposal.status = payload.decision
    vuln.status = (
        "approved_for_validation" if payload.decision == "approved" else "open"
    )
    db.commit()
    db.refresh(proposal)
    return _build_remediation_response(proposal, vuln, db)


@router.post("/{remediation_id}/validate", response_model=RemediationProposalResponse)
def run_remediation_validation(
    remediation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RemediationProposalResponse:
    """Validate an approved remediation proposal via before/after scans and Docker sandbox."""
    proposal = db.get(RemediationProposal, remediation_id)
    if proposal is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Remediation proposal not found.",
        )
    vuln = _get_authorized_vulnerability(proposal.vulnerability_id, current_user, db)

    if proposal.status not in {
        "approved",
        "validation_failed",
        "needs_review",
        "validated",
    }:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Remediation must be explicitly approved by a developer before validation.",
        )

    scan = db.get(Scan, vuln.scan_id)
    repo = db.get(Repository, scan.repository_id) if scan else None
    if scan is None or repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Associated scan or repository not found.",
        )

    validate_remediation(proposal=proposal, vuln=vuln, scan=scan, repo=repo, db=db)
    db.refresh(proposal)
    return _build_remediation_response(proposal, vuln, db)
