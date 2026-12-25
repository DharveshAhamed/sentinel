"""LangGraph central orchestrator coordinating Sentinel's specialized AI agents."""

from datetime import datetime, timezone
import logging
from typing import Any, TypedDict
import uuid

from langgraph.graph import END, START, StateGraph
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.investigator import investigate_finding
from app.agents.remediator import propose_remediation
from app.agents.reporter import generate_security_report
from app.agents.risk_assessor import assess_finding_risk
from app.models.agent import Agent, AgentLog, AgentTask
from app.models.remediation import RemediationProposal, Report
from app.models.repository import Repository, Scan, Vulnerability

logger = logging.getLogger(__name__)

MAX_FINDINGS_PER_RUN = 10
SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}

DEFAULT_AGENTS = [
    ("Security Scanner Agent", "scanner", "Runs Semgrep, Gitleaks, Bandit, and OSV-Scanner and normalizes evidence."),
    ("Vulnerability Investigation Agent", "investigator", "Examines scanner evidence, attack paths, and false-positive likelihood."),
    ("Risk Assessment Agent", "risk_assessor", "Scores exploitability and prioritizes remediation order."),
    ("Remediation Agent", "remediator", "Proposes minimal secure code fixes and explains security improvements."),
    ("Testing and Validation Agent", "tester", "Validates proposed patches against test suites and re-scans (Phase 6)."),
    ("Reporting Agent", "reporter", "Generates developer-friendly security assessment reports."),
]


class WorkforceState(TypedDict):
    """Shared structured state passed across LangGraph nodes."""

    scan_id: str
    repository_name: str
    branch: str
    commit_sha: str
    findings: list[dict[str, Any]]
    investigations: dict[str, dict[str, Any]]
    risk_assessments: dict[str, dict[str, Any]]
    remediations: dict[str, dict[str, Any]]
    report: dict[str, Any]


def ensure_default_agents(db: Session) -> dict[str, Agent]:
    """Ensure all 6 Sentinel workforce agents exist in PostgreSQL and return by type."""
    existing = {
        a.agent_type: a
        for a in db.execute(select(Agent)).scalars().all()
    }
    created_any = False
    for name, agent_type, description in DEFAULT_AGENTS:
        if agent_type not in existing:
            agent = Agent(
                name=name,
                agent_type=agent_type,
                description=description,
                enabled=True,
            )
            db.add(agent)
            existing[agent_type] = agent
            created_any = True
    if created_any:
        db.commit()
        for agent in existing.values():
            db.refresh(agent)
    return existing


def _start_task(
    db: Session, scan_uuid: uuid.UUID, agent: Agent, input_data: dict[str, Any]
) -> AgentTask:
    task = AgentTask(
        scan_id=scan_uuid,
        agent_id=agent.id,
        task_status="running",
        input_data=input_data,
        started_at=datetime.now(timezone.utc),
    )
    db.add(task)
    db.flush()
    db.add(
        AgentLog(
            task_id=task.id,
            log_level="INFO",
            message=f"{agent.name} started processing.",
        )
    )
    db.commit()
    return task


def _complete_task(
    db: Session, task: AgentTask, output_data: dict[str, Any], message: str
) -> None:
    task.task_status = "completed"
    task.output_data = output_data
    task.completed_at = datetime.now(timezone.utc)
    db.add(AgentLog(task_id=task.id, log_level="INFO", message=message))
    db.commit()


def _fail_task(db: Session, task: AgentTask, error_message: str) -> None:
    task.task_status = "failed"
    task.output_data = {"error": error_message}
    task.completed_at = datetime.now(timezone.utc)
    db.add(AgentLog(task_id=task.id, log_level="ERROR", message=error_message))
    db.commit()


def build_workforce_graph(
    db: Session | None = None,
    agents_by_type: dict[str, Agent] | None = None,
):
    """Compile the deterministic LangGraph multi-agent workflow.

    When db is None (unit tests), runs purely in memory without database writes.
    """

    def check_findings_route(state: WorkforceState) -> str:
        return "investigator" if state["findings"] else "reporter"

    def investigator_node(state: WorkforceState) -> dict[str, Any]:
        task = None
        if db is not None and agents_by_type is not None:
            task = _start_task(
                db,
                uuid.UUID(state["scan_id"]),
                agents_by_type["investigator"],
                {"findings_count": len(state["findings"])},
            )
        results: dict[str, dict[str, Any]] = {}
        try:
            for finding in state["findings"]:
                output = investigate_finding(finding)
                results[finding["id"]] = output.model_dump()
            if db is not None and task is not None:
                _complete_task(
                    db,
                    task,
                    {"investigated_count": len(results), "results": results},
                    f"Investigated {len(results)} finding(s).",
                )
            return {"investigations": results}
        except Exception as exc:
            if db is not None and task is not None:
                _fail_task(db, task, str(exc))
            raise

    def risk_assessor_node(state: WorkforceState) -> dict[str, Any]:
        task = None
        if db is not None and agents_by_type is not None:
            task = _start_task(
                db,
                uuid.UUID(state["scan_id"]),
                agents_by_type["risk_assessor"],
                {"findings_count": len(state["findings"])},
            )
        results: dict[str, dict[str, Any]] = {}
        try:
            for finding in state["findings"]:
                fid = finding["id"]
                output = assess_finding_risk(
                    finding, state["investigations"].get(fid, {})
                )
                results[fid] = output.model_dump()
            if db is not None and task is not None:
                _complete_task(
                    db,
                    task,
                    {"assessed_count": len(results), "results": results},
                    f"Assessed risk for {len(results)} finding(s).",
                )
            return {"risk_assessments": results}
        except Exception as exc:
            if db is not None and task is not None:
                _fail_task(db, task, str(exc))
            raise

    def remediator_node(state: WorkforceState) -> dict[str, Any]:
        task = None
        if db is not None and agents_by_type is not None:
            task = _start_task(
                db,
                uuid.UUID(state["scan_id"]),
                agents_by_type["remediator"],
                {"findings_count": len(state["findings"])},
            )
        results: dict[str, dict[str, Any]] = {}
        try:
            for finding in state["findings"]:
                fid = finding["id"]
                output = propose_remediation(
                    finding,
                    state["investigations"].get(fid, {}),
                    state["risk_assessments"].get(fid, {}),
                )
                results[fid] = output.model_dump()

                # Persist remediation proposal awaiting explicit human approval
                if db is not None:
                    db.add(
                        RemediationProposal(
                            vulnerability_id=uuid.UUID(fid),
                            proposed_patch=output.proposed_patch,
                            explanation=(
                                f"{output.vulnerability_explanation}\n\n"
                                f"Security improvement: {output.security_improvement}\n\n"
                                f"Potential side effects: {output.potential_side_effects}"
                            ),
                            status="pending",
                        )
                    )
            if db is not None and task is not None:
                _complete_task(
                    db,
                    task,
                    {"proposals_created": len(results), "results": results},
                    f"Generated {len(results)} remediation proposal(s) awaiting developer approval.",
                )
            return {"remediations": results}
        except Exception as exc:
            if db is not None and task is not None:
                _fail_task(db, task, str(exc))
            raise

    def reporter_node(state: WorkforceState) -> dict[str, Any]:
        task = None
        if db is not None and agents_by_type is not None:
            task = _start_task(
                db,
                uuid.UUID(state["scan_id"]),
                agents_by_type["reporter"],
                {"findings_count": len(state["findings"])},
            )
        try:
            combined_summary = [
                {
                    "title": f["title"],
                    "severity": f["severity"],
                    "file": f["affected_file"],
                    "investigation": state["investigations"].get(f["id"]),
                    "risk": state["risk_assessments"].get(f["id"]),
                }
                for f in state["findings"]
            ]
            report_output = generate_security_report(
                repository_name=state["repository_name"],
                branch=state["branch"],
                commit_sha=state["commit_sha"],
                findings_summary=combined_summary,
            )
            report_dict = report_output.model_dump()

            if db is not None:
                db.add(
                    Report(
                        scan_id=uuid.UUID(state["scan_id"]),
                        report_type="security_assessment",
                        report_data={
                            **report_dict,
                            "findings_analyzed": len(state["findings"]),
                            "investigations": state["investigations"],
                            "risk_assessments": state["risk_assessments"],
                        },
                    )
                )
            if db is not None and task is not None:
                _complete_task(
                    db,
                    task,
                    report_dict,
                    "Generated final security assessment report.",
                )
            return {"report": report_dict}
        except Exception as exc:
            if db is not None and task is not None:
                _fail_task(db, task, str(exc))
            raise

    graph = StateGraph(WorkforceState)
    graph.add_node("investigator", investigator_node)
    graph.add_node("risk_assessor", risk_assessor_node)
    graph.add_node("remediator", remediator_node)
    graph.add_node("reporter", reporter_node)

    graph.add_conditional_edges(
        START,
        check_findings_route,
        {"investigator": "investigator", "reporter": "reporter"},
    )
    graph.add_edge("investigator", "risk_assessor")
    graph.add_edge("risk_assessor", "remediator")
    graph.add_edge("remediator", "reporter")
    graph.add_edge("reporter", END)

    return graph.compile()


def run_workforce_for_scan(scan_id: uuid.UUID, db: Session) -> dict[str, Any]:
    """Load scan findings from PostgreSQL and execute the LangGraph agent workflow."""
    scan = db.get(Scan, scan_id)
    if scan is None:
        raise ValueError(f"Scan {scan_id} not found.")
    repo = db.get(Repository, scan.repository_id)
    if repo is None:
        raise ValueError(f"Repository for scan {scan_id} not found.")

    agents_by_type = ensure_default_agents(db)

    vulns = list(
        db.execute(
            select(Vulnerability).where(Vulnerability.scan_id == scan_id)
        ).scalars().all()
    )
    vulns.sort(key=lambda v: SEVERITY_ORDER.get(v.severity.lower(), 99))
    selected = vulns[:MAX_FINDINGS_PER_RUN]

    serialized_findings = [
        {
            "id": str(v.id),
            "rule_id": v.rule_id,
            "title": v.title,
            "description": v.description,
            "severity": v.severity,
            "affected_file": v.affected_file,
            "line_number": v.line_number,
            "confidence": v.confidence,
            "evidence": v.evidence,
        }
        for v in selected
    ]

    app_graph = build_workforce_graph(db=db, agents_by_type=agents_by_type)
    initial_state: WorkforceState = {
        "scan_id": str(scan.id),
        "repository_name": repo.full_name,
        "branch": scan.branch,
        "commit_sha": scan.commit_sha,
        "findings": serialized_findings,
        "investigations": {},
        "risk_assessments": {},
        "remediations": {},
        "report": {},
    }
    return app_graph.invoke(initial_state)
