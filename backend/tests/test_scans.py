"""Automated tests for scanner output normalization, secret redaction, and scan auth."""

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.services.scan_service import (
    parse_bandit_output,
    parse_gitleaks_output,
    parse_osv_output,
    parse_semgrep_output,
)

client = TestClient(app)


def test_parse_semgrep_output_normalizes_path_and_severity() -> None:
    root = Path("/tmp/sentinel_repo")
    raw = json.dumps(
        {
            "results": [
                {
                    "check_id": "python.lang.security.audit.eval-detected",
                    "path": "/tmp/sentinel_repo/app/utils.py",
                    "start": {"line": 42},
                    "extra": {
                        "message": "Avoid eval().",
                        "severity": "ERROR",
                        "lines": "eval(user_input)",
                        "metadata": {"confidence": "HIGH", "cwe": ["CWE-95"]},
                    },
                }
            ]
        }
    )
    findings = parse_semgrep_output(raw, root)
    assert len(findings) == 1
    assert findings[0].severity == "high"
    assert findings[0].affected_file == "app/utils.py"
    assert findings[0].line_number == 42


def test_parse_gitleaks_output_redacts_secret() -> None:
    root = Path("/tmp/sentinel_repo")
    secret_val = "sk_live_1234567890abcdef"
    raw = json.dumps(
        [
            {
                "RuleID": "stripe-access-token",
                "Description": "Stripe Secret Key",
                "File": "/tmp/sentinel_repo/config.py",
                "StartLine": 9,
                "Secret": secret_val,
                "Fingerprint": "abc123",
            }
        ]
    )
    findings = parse_gitleaks_output(raw, root)
    assert len(findings) == 1
    assert findings[0].severity == "critical"
    assert secret_val not in findings[0].evidence["redacted_match"]
    assert "REDACTED" in findings[0].evidence["redacted_match"]


def test_parse_bandit_output() -> None:
    root = Path("/tmp/sentinel_repo")
    raw = json.dumps(
        {
            "results": [
                {
                    "test_id": "B608",
                    "test_name": "hardcoded_sql_expressions",
                    "issue_severity": "MEDIUM",
                    "issue_confidence": "LOW",
                    "issue_text": "Possible SQL injection.",
                    "filename": "/tmp/sentinel_repo/db.py",
                    "line_number": 15,
                    "code": 'f"SELECT * FROM users WHERE id={uid}"',
                }
            ]
        }
    )
    findings = parse_bandit_output(raw, root)
    assert len(findings) == 1
    assert findings[0].rule_id == "bandit.B608"
    assert findings[0].affected_file == "db.py"


def test_parse_osv_output() -> None:
    root = Path("/tmp/sentinel_repo")
    raw = json.dumps(
        {
            "results": [
                {
                    "source": {"path": "/tmp/sentinel_repo/requirements.txt"},
                    "packages": [
                        {
                            "package": {
                                "name": "requests",
                                "version": "2.25.0",
                                "ecosystem": "PyPI",
                            },
                            "vulnerabilities": [
                                {
                                    "id": "GHSA-j8r2-6x86-q33q",
                                    "summary": "Unintended leak of Proxy-Authorization header.",
                                    "severity": [{"type": "CVSS_V3", "score": "6.1"}],
                                }
                            ],
                        }
                    ],
                }
            ]
        }
    )
    findings = parse_osv_output(raw, root)
    assert len(findings) == 1
    assert findings[0].rule_id == "osv.GHSA-j8r2-6x86-q33q"
    assert findings[0].evidence["package"] == "requests"


def test_scans_require_auth() -> None:
    assert client.get("/api/scans").status_code == 401
    assert client.get("/api/vulnerabilities").status_code == 401
