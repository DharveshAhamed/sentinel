"""Automated tests for remediation schemas, secret-safe snippet extraction, and auth guards."""

from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest
from pydantic import ValidationError

from app.api.remediation import _extract_original_code
from app.main import app
from app.schemas.remediation import ApprovalDecisionRequest

client = TestClient(app)


def test_approval_decision_accepts_only_approved_or_rejected() -> None:
    assert ApprovalDecisionRequest(decision="approved").decision == "approved"
    assert ApprovalDecisionRequest(decision="rejected").decision == "rejected"
    with pytest.raises(ValidationError):
        ApprovalDecisionRequest(decision="auto_merge")  # type: ignore[arg-type]


def test_extract_original_code_prefers_snippet_and_respects_redaction() -> None:
    vuln_with_snippet = SimpleNamespace(
        affected_file="app/db.py",
        evidence={"code_snippet": 'cursor.execute(f"SELECT * FROM u WHERE id={uid}")'},
    )
    assert "cursor.execute" in _extract_original_code(vuln_with_snippet)  # type: ignore[arg-type]

    vuln_with_secret = SimpleNamespace(
        affected_file="config.py",
        evidence={"redacted_match": "sk_***REDACTED***ef"},
    )
    extracted = _extract_original_code(vuln_with_secret)  # type: ignore[arg-type]
    assert "REDACTED" in extracted


def test_remediation_routes_require_auth() -> None:
    assert client.get("/api/remediation").status_code == 401
    assert (
        client.post(
            "/api/remediation/11111111-1111-1111-1111-111111111111/approve",
            json={"decision": "approved"},
        ).status_code
        == 401
    )
