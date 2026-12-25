"""API endpoints for triggering and monitoring the Sentinel AI workforce and reports."""

import logging
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.orchestrator import ensure_default_agents, run_workforce_for_scan
from app.core.permissions import get_current_user, require_organization_membership
from app.db.session import SessionLocal, get_db
from app.models.agent import Agent, AgentLog, AgentTask
from app.models.auth import OrganizationMember, User
from app.models.remediation import Report
from app.models.repository import Repository, Scan
from app.schemas.agent import (
    AgentLogResponse,
    AgentResponse,
    AgentTaskResponse,
    ReportResponse,
    WorkforceRunResponse,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["AI Workforce & Reports"])


def _run_workforce_background(scan_id: uuid.UUID) -> None:
    """Execute the LangGraph multi-agent workflow in a dedicated DB session."""
    db = SessionLocal()
    try:
        run_workforce_for_scan(scan_id=scan_id, db=db)
    except Exception:
        logger.exception("AI workforce execution failed for scan %s", scan_id)
    finally:
        db.close()


@router.get("/agents", response_model=list[AgentResponse])
def list_agents(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Agent]:
    """List all registered Sentinel AI workforce agents."""
    ensure_default_agents(db)
    return list(db.execute(select(Agent).order_by(Agent.name.asc())).scalars().all())


@router.post(
    "/agents/scans/{scan_id}/run",
    response_model=WorkforceRunResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def trigger_ai_workforce(
    scan_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WorkforceRunResponse:
    """Launch the LangGraph multi-agent workflow for a completed security scan."""
    scan = db.get(Scan, scan_id)
    if scan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scan not found.")
    repo = db.get(Repository, scan.repository_id)
    if repo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    require_organization_membership(repo.organization_id, current_user, db)

    if scan.status != "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Scan must be 'completed' before deploying AI agents (current status: {scan.status}).",
        )

    ensure_default_agents(db)
    background_tasks.add_task(_run_workforce_background, scan.id)
    return WorkforceRunResponse(
        scan_id=scan.id,
        status="queued",
        message="Sentinel AI workforce deployed. Monitor progress via /api/agents/tasks.",
    )


@router.get("/agents/tasks", response_model=list[AgentTaskResponse])
def list_agent_tasks(
    scan_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AgentTaskResponse]:
    """List AI agent tasks across the user's organizations (optionally filtered by scan)."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(AgentTask, Agent.name, Agent.agent_type)
        .join(Agent, Agent.id == AgentTask.agent_id)
        .join(Scan, Scan.id == AgentTask.scan_id)
        .join(Repository, Repository.id == Scan.repository_id)
        .where(Repository.organization_id.in_(org_ids_stmt))
    )
    if scan_id is not None:
        stmt = stmt.where(AgentTask.scan_id == scan_id)

    stmt = stmt.order_by(AgentTask.started_at.desc().nullslast()).limit(100)
    rows = db.execute(stmt).all()

    return [
        AgentTaskResponse(
            id=task.id,
            scan_id=task.scan_id,
            agent_id=task.agent_id,
            agent_name=agent_name,
            agent_type=agent_type,
            task_status=task.task_status,
            input_data=task.input_data,
            output_data=task.output_data,
            started_at=task.started_at,
            completed_at=task.completed_at,
        )
        for task, agent_name, agent_type in rows
    ]


@router.get("/agents/tasks/{task_id}/logs", response_model=list[AgentLogResponse])
def get_task_logs(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AgentLog]:
    """Return execution audit logs for a specific AI agent task."""
    task = db.get(AgentTask, task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Agent task not found.")
    scan = db.get(Scan, task.scan_id)
    repo = db.get(Repository, scan.repository_id) if scan else None
    if repo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    require_organization_membership(repo.organization_id, current_user, db)

    stmt = (
        select(AgentLog)
        .where(AgentLog.task_id == task_id)
        .order_by(AgentLog.created_at.asc())
    )
    return list(db.execute(stmt).scalars().all())


@router.get("/reports", response_model=list[ReportResponse])
def list_reports(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Report]:
    """List generated security assessment reports for the user's organizations."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(Report)
        .join(Scan, Scan.id == Report.scan_id)
        .join(Repository, Repository.id == Scan.repository_id)
        .where(Repository.organization_id.in_(org_ids_stmt))
        .order_by(Report.created_at.desc())
        .limit(50)
    )
    return list(db.execute(stmt).scalars().all())


@router.get("/reports/{report_id}", response_model=ReportResponse)
def get_report(
    report_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Report:
    """Return a specific security assessment report."""
    report = db.get(Report, report_id)
    if report is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
    scan = db.get(Scan, report.scan_id)
    repo = db.get(Repository, scan.repository_id) if scan else None
    if repo is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found.")

    require_organization_membership(repo.organization_id, current_user, db)
    return report
