"""Security scan execution and finding retrieval routes."""

from datetime import datetime, timezone
import logging
from pathlib import Path
import tempfile
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permissions import get_current_user, require_organization_membership
from app.db.session import SessionLocal, get_db
from app.models.auth import OrganizationMember, User
from app.models.repository import Repository, Scan, Vulnerability
from app.schemas.scan import CreateScanRequest, ScanResponse, VulnerabilityResponse
from app.services.github_service import download_repository_archive, get_latest_commit
from app.services.scan_service import run_all_scanners

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["Scans & Vulnerabilities"])


def _build_scan_response(scan: Scan, db: Session, repo_name: str | None = None) -> ScanResponse:
    """Attach finding severity counts to a Scan record."""
    findings = list(
        db.execute(
            select(Vulnerability.severity).where(Vulnerability.scan_id == scan.id)
        ).scalars().all()
    )
    return ScanResponse(
        id=scan.id,
        repository_id=scan.repository_id,
        repository_name=repo_name,
        commit_sha=scan.commit_sha,
        branch=scan.branch,
        status=scan.status,
        started_at=scan.started_at,
        completed_at=scan.completed_at,
        findings_count=len(findings),
        critical_count=sum(1 for s in findings if s == "critical"),
        high_count=sum(1 for s in findings if s == "high"),
        medium_count=sum(1 for s in findings if s == "medium"),
        low_count=sum(1 for s in findings if s == "low"),
    )


def _execute_scan_job(scan_id: uuid.UUID) -> None:
    """Background worker that downloads a repo snapshot, runs scanners, and saves findings."""
    db = SessionLocal()
    try:
        scan = db.get(Scan, scan_id)
        if scan is None:
            return
        repo = db.get(Repository, scan.repository_id)
        if repo is None or repo.installation_id is None:
            scan.status = "failed"
            scan.completed_at = datetime.now(timezone.utc)
            db.commit()
            return

        scan.status = "running"
        scan.started_at = datetime.now(timezone.utc)
        db.commit()

        with tempfile.TemporaryDirectory(prefix="sentinel_scan_") as tmp_dir:
            repo_root = download_repository_archive(
                installation_id=repo.installation_id,
                full_name=repo.full_name,
                ref=scan.branch,
                destination=Path(tmp_dir),
            )
            findings, executed = run_all_scanners(repo_root)
            logger.info(
                "Scan %s completed with scanners=%s findings=%d",
                scan.id,
                executed,
                len(findings),
            )

            for item in findings:
                db.add(
                    Vulnerability(
                        scan_id=scan.id,
                        rule_id=item.rule_id,
                        title=item.title,
                        description=item.description,
                        severity=item.severity,
                        affected_file=item.affected_file,
                        line_number=item.line_number,
                        evidence=item.evidence,
                        confidence=item.confidence,
                        status="open",
                    )
                )

        scan.status = "completed"
        scan.completed_at = datetime.now(timezone.utc)
        db.commit()
    except Exception:
        logger.exception("Scan job %s failed.", scan_id)
        scan = db.get(Scan, scan_id)
        if scan is not None:
            scan.status = "failed"
            scan.completed_at = datetime.now(timezone.utc)
            db.commit()
    finally:
        db.close()


@router.post("/scans", response_model=ScanResponse, status_code=status.HTTP_202_ACCEPTED)
def start_scan(
    payload: CreateScanRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanResponse:
    """Queue a new security scan for a connected repository."""
    repo = db.get(Repository, payload.repository_id)
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found.",
        )

    require_organization_membership(repo.organization_id, current_user, db)

    if repo.installation_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Repository has no GitHub App installation linked.",
        )

    target_branch = payload.branch or repo.default_branch
    latest = get_latest_commit(repo.installation_id, repo.full_name, target_branch)
    commit_sha = latest["sha"] if latest and latest.get("sha") else "unknown"

    scan = Scan(
        repository_id=repo.id,
        commit_sha=commit_sha,
        branch=target_branch,
        status="queued",
    )
    db.add(scan)
    db.commit()
    db.refresh(scan)

    background_tasks.add_task(_execute_scan_job, scan.id)
    return _build_scan_response(scan, db, repo_name=repo.full_name)


@router.get("/scans", response_model=list[ScanResponse])
def list_scans(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ScanResponse]:
    """List recent security scans across the user's organizations."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(Scan, Repository.full_name)
        .join(Repository, Repository.id == Scan.repository_id)
        .where(Repository.organization_id.in_(org_ids_stmt))
        .order_by(Scan.started_at.desc().nullslast())
        .limit(50)
    )
    rows = db.execute(stmt).all()
    return [_build_scan_response(scan, db, repo_name=full_name) for scan, full_name in rows]


@router.get("/scans/{scan_id}", response_model=ScanResponse)
def get_scan(
    scan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ScanResponse:
    """Return status and severity counts for a single scan."""
    scan = db.get(Scan, scan_id)
    if scan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan not found.",
        )
    repo = db.get(Repository, scan.repository_id)
    if repo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    require_organization_membership(repo.organization_id, current_user, db)
    return _build_scan_response(scan, db, repo_name=repo.full_name)


@router.get("/scans/{scan_id}/findings", response_model=list[VulnerabilityResponse])
def get_scan_findings(
    scan_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Vulnerability]:
    """Return all normalized vulnerabilities detected in a specific scan."""
    scan = db.get(Scan, scan_id)
    if scan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan not found.",
        )
    repo = db.get(Repository, scan.repository_id)
    if repo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    require_organization_membership(repo.organization_id, current_user, db)

    stmt = (
        select(Vulnerability)
        .where(Vulnerability.scan_id == scan_id)
        .order_by(Vulnerability.severity.asc(), Vulnerability.affected_file.asc())
    )
    return list(db.execute(stmt).scalars().all())


@router.get("/vulnerabilities", response_model=list[VulnerabilityResponse])
def list_vulnerabilities(
    severity: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Vulnerability]:
    """List vulnerabilities across all repositories belonging to the user's organizations."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(Vulnerability)
        .join(Scan, Scan.id == Vulnerability.scan_id)
        .join(Repository, Repository.id == Scan.repository_id)
        .where(Repository.organization_id.in_(org_ids_stmt))
    )
    if severity:
        stmt = stmt.where(Vulnerability.severity == severity.lower())
    stmt = stmt.limit(200)
    return list(db.execute(stmt).scalars().all())
