"""Automated tests for the LangGraph multi-agent orchestrator and agent API guards."""

from fastapi.testclient import TestClient

from app.agents.orchestrator import WorkforceState, build_workforce_graph
from app.main import app
from app.schemas.agent import (
    InvestigationOutput,
    RemediationOutput,
    RiskAssessmentOutput,
    SecurityReportOutput,
)

client = TestClient(app)


def test_orchestrator_skips_investigation_when_no_findings(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.agents.orchestrator.generate_security_report",
        lambda **_kwargs: SecurityReportOutput(
            executive_summary="No security vulnerabilities were detected in this scan.",
            risk_posture="healthy",
            key_findings_summary=[],
            recommended_next_steps=["Continue running automated scans on pull requests."],
        ),
    )

    graph = build_workforce_graph(db=None, agents_by_type=None)
    state: WorkforceState = {
        "scan_id": "11111111-1111-1111-1111-111111111111",
        "repository_name": "demo/clean-repo",
        "branch": "main",
        "commit_sha": "abcdef1",
        "findings": [],
        "investigations": {},
        "risk_assessments": {},
        "remediations": {},
        "report": {},
    }
    result = graph.invoke(state)
    assert result["investigations"] == {}
    assert result["report"]["risk_posture"] == "healthy"


def test_orchestrator_runs_full_pipeline_for_findings(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.agents.orchestrator.investigate_finding",
        lambda _f: InvestigationOutput(
            is_likely_true_positive=True,
            confidence="high",
            summary="Unsanitized input reaches eval() call.",
            attack_path="Attacker supplies arbitrary Python expression.",
            evidence_citations=["app/utils.py:42"],
            uncertainty_notes="Caller validation was not included in snippet.",
        ),
    )
    monkeypatch.setattr(
        "app.agents.orchestrator.assess_finding_risk",
        lambda _f, _i: RiskAssessmentOutput(
            adjusted_severity="critical",
            risk_score=95,
            priority="P0",
            exploitability_rationale="Direct remote code execution risk.",
            recommended_sla="Fix immediately before deployment.",
        ),
    )
    monkeypatch.setattr(
        "app.agents.orchestrator.propose_remediation",
        lambda _f, _i, _r: RemediationOutput(
            vulnerability_explanation="eval() executes arbitrary code.",
            proposed_patch="Replace eval(user_input) with ast.literal_eval(user_input).",
            security_improvement="Restricts parsing to safe Python literals.",
            potential_side_effects="Expressions relying on dynamic functions will raise ValueError.",
        ),
    )
    monkeypatch.setattr(
        "app.agents.orchestrator.generate_security_report",
        lambda **_kwargs: SecurityReportOutput(
            executive_summary="1 critical RCE finding requires immediate remediation.",
            risk_posture="critical",
            key_findings_summary=["Critical eval() usage in app/utils.py:42"],
            recommended_next_steps=["Review and approve the proposed ast.literal_eval patch."],
        ),
    )

    graph = build_workforce_graph(db=None, agents_by_type=None)
    state: WorkforceState = {
        "scan_id": "11111111-1111-1111-1111-111111111111",
        "repository_name": "demo/vuln-repo",
        "branch": "main",
        "commit_sha": "abcdef1",
        "findings": [
            {
                "id": "22222222-2222-2222-2222-222222222222",
                "rule_id": "semgrep.eval",
                "title": "Semgrep: Eval Detected",
                "description": "Avoid eval().",
                "severity": "high",
                "affected_file": "app/utils.py",
                "line_number": 42,
                "confidence": "high",
                "evidence": {"scanner": "semgrep"},
            }
        ],
        "investigations": {},
        "risk_assessments": {},
        "remediations": {},
        "report": {},
    }
    result = graph.invoke(state)
    fid = "22222222-2222-2222-2222-222222222222"
    assert result["investigations"][fid]["is_likely_true_positive"] is True
    assert result["risk_assessments"][fid]["priority"] == "P0"
    assert "ast.literal_eval" in result["remediations"][fid]["proposed_patch"]
    assert result["report"]["risk_posture"] == "critical"


def test_agent_and_report_routes_require_auth() -> None:
    assert client.get("/api/agents").status_code == 401
    assert client.get("/api/agents/tasks").status_code == 401
    assert client.get("/api/reports").status_code == 401
