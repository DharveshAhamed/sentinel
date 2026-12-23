"""Security scanning service: executes scanners and normalizes findings."""

from dataclasses import dataclass, field
from pathlib import Path
import json
import logging
import shutil
import subprocess
from typing import Any

logger = logging.getLogger(__name__)

SCANNER_TIMEOUT_SECONDS = 180


@dataclass
class NormalizedFinding:
    """Common vulnerability format produced by all Sentinel security scanners."""

    rule_id: str
    title: str
    description: str
    severity: str  # critical | high | medium | low | info
    affected_file: str
    line_number: int | None
    confidence: str  # high | medium | low
    evidence: dict[str, Any] = field(default_factory=dict)


def _normalize_severity(raw: str | None) -> str:
    """Map scanner-specific severity labels onto Sentinel's 5-level scale."""
    if not raw:
        return "medium"
    value = raw.strip().lower()
    if value in {"critical", "blocker"}:
        return "critical"
    if value in {"high", "error"}:
        return "high"
    if value in {"medium", "warning", "moderate"}:
        return "medium"
    if value in {"low", "info", "informational", "note"}:
        return "low"
    return "medium"


def _relative_path(file_path: str, repo_root: Path) -> str:
    """Convert an absolute temp scan path to a clean repository-relative path."""
    try:
        return str(Path(file_path).resolve().relative_to(repo_root.resolve()))
    except (ValueError, OSError):
        root_str = str(repo_root)
        if file_path.startswith(root_str):
            return file_path[len(root_str):].lstrip("/")
        return file_path


def _redact_secret(value: str | None) -> str:
    """Redact secret values before saving evidence to the database."""
    if not value:
        return "[REDACTED]"
    if len(value) <= 6:
        return "***REDACTED***"
    return f"{value[:3]}***REDACTED***{value[-2:]}"


def _run_command(args: list[str], cwd: Path) -> subprocess.CompletedProcess[str] | None:
    """Run a scanner CLI safely with shell=False and a strict timeout."""
    if shutil.which(args[0]) is None:
        logger.warning("Scanner binary '%s' not found on PATH; skipping.", args[0])
        return None
    try:
        return subprocess.run(
            args,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=SCANNER_TIMEOUT_SECONDS,
            shell=False,
            check=False,
        )
    except subprocess.TimeoutExpired:
        logger.error("Scanner '%s' timed out after %ss.", args[0], SCANNER_TIMEOUT_SECONDS)
        return None
    except OSError as exc:
        logger.error("Failed to execute scanner '%s': %s", args[0], exc)
        return None


def parse_semgrep_output(raw_json: str, repo_root: Path) -> list[NormalizedFinding]:
    """Parse Semgrep JSON output into normalized findings."""
    findings: list[NormalizedFinding] = []
    if not raw_json.strip():
        return findings
    try:
        data = json.loads(raw_json)
    except json.JSONDecodeError:
        return findings

    for item in data.get("results", []):
        extra = item.get("extra", {})
        metadata = extra.get("metadata", {})
        rule_id = item.get("check_id", "semgrep.unknown")
        message = extra.get("message", "Potential insecure coding pattern detected.")
        start_line = item.get("start", {}).get("line")

        findings.append(
            NormalizedFinding(
                rule_id=rule_id,
                title=f"Semgrep: {rule_id.split('.')[-1].replace('-', ' ').title()}",
                description=message,
                severity=_normalize_severity(extra.get("severity")),
                affected_file=_relative_path(item.get("path", ""), repo_root),
                line_number=int(start_line) if isinstance(start_line, int) else None,
                confidence=_normalize_severity(metadata.get("confidence", "medium")),
                evidence={
                    "scanner": "semgrep",
                    "code_snippet": extra.get("lines", ""),
                    "cwe": metadata.get("cwe"),
                    "owasp": metadata.get("owasp"),
                },
            )
        )
    return findings


def parse_gitleaks_output(raw_json: str, repo_root: Path) -> list[NormalizedFinding]:
    """Parse Gitleaks JSON output into normalized findings with redacted secrets."""
    findings: list[NormalizedFinding] = []
    if not raw_json.strip():
        return findings
    try:
        data = json.loads(raw_json)
    except json.JSONDecodeError:
        return findings

    if not isinstance(data, list):
        return findings

    for item in data:
        rule_id = item.get("RuleID", "gitleaks.secret")
        description = item.get("Description", "Potential exposed secret detected.")
        start_line = item.get("StartLine")

        findings.append(
            NormalizedFinding(
                rule_id=f"gitleaks.{rule_id}",
                title=f"Exposed Secret: {description}",
                description=description,
                severity="critical",
                affected_file=_relative_path(item.get("File", ""), repo_root),
                line_number=int(start_line) if isinstance(start_line, int) else None,
                confidence="high",
                evidence={
                    "scanner": "gitleaks",
                    "redacted_match": _redact_secret(item.get("Secret") or item.get("Match")),
                    "fingerprint": item.get("Fingerprint"),
                },
            )
        )
    return findings


def parse_bandit_output(raw_json: str, repo_root: Path) -> list[NormalizedFinding]:
    """Parse Bandit JSON output into normalized Python security findings."""
    findings: list[NormalizedFinding] = []
    if not raw_json.strip():
        return findings
    try:
        data = json.loads(raw_json)
    except json.JSONDecodeError:
        return findings

    for item in data.get("results", []):
        test_id = item.get("test_id", "B000")
        test_name = item.get("test_name", "security_issue")
        line_no = item.get("line_number")

        findings.append(
            NormalizedFinding(
                rule_id=f"bandit.{test_id}",
                title=f"Bandit ({test_id}): {test_name.replace('_', ' ').title()}",
                description=item.get("issue_text", "Python security issue detected."),
                severity=_normalize_severity(item.get("issue_severity")),
                affected_file=_relative_path(item.get("filename", ""), repo_root),
                line_number=int(line_no) if isinstance(line_no, int) else None,
                confidence=str(item.get("issue_confidence", "medium")).lower(),
                evidence={
                    "scanner": "bandit",
                    "code_snippet": item.get("code", ""),
                    "cwe": item.get("issue_cwe", {}).get("id"),
                    "more_info": item.get("more_info"),
                },
            )
        )
    return findings


def parse_osv_output(raw_json: str, repo_root: Path) -> list[NormalizedFinding]:
    """Parse OSV-Scanner JSON output into normalized dependency findings."""
    findings: list[NormalizedFinding] = []
    if not raw_json.strip():
        return findings
    try:
        data = json.loads(raw_json)
    except json.JSONDecodeError:
        return findings

    for result in data.get("results", []):
        source_path = result.get("source", {}).get("path", "")
        rel_path = _relative_path(source_path, repo_root)

        for pkg in result.get("packages", []):
            pkg_info = pkg.get("package", {})
            pkg_name = pkg_info.get("name", "unknown-package")
            pkg_version = pkg_info.get("version", "")

            for vuln in pkg.get("vulnerabilities", []):
                vuln_id = vuln.get("id", "OSV-UNKNOWN")
                summary = vuln.get("summary") or vuln.get("details", "Known dependency vulnerability.")
                severity_list = vuln.get("severity", [])
                raw_severity = "high" if severity_list else "medium"

                findings.append(
                    NormalizedFinding(
                        rule_id=f"osv.{vuln_id}",
                        title=f"Vulnerable Dependency: {pkg_name} ({vuln_id})",
                        description=summary[:1000],
                        severity=raw_severity,
                        affected_file=rel_path,
                        line_number=None,
                        confidence="high",
                        evidence={
                            "scanner": "osv-scanner",
                            "package": pkg_name,
                            "version": pkg_version,
                            "ecosystem": pkg_info.get("ecosystem"),
                            "aliases": vuln.get("aliases", []),
                        },
                    )
                )
    return findings


def run_all_scanners(repo_root: Path) -> tuple[list[NormalizedFinding], list[str]]:
    """Run all available scanners against repo_root and return normalized findings."""
    all_findings: list[NormalizedFinding] = []
    executed_scanners: list[str] = []

    # 1. Semgrep (static application security testing)
    semgrep_proc = _run_command(
        ["semgrep", "scan", "--config", "auto", "--json", "--quiet", "."],
        cwd=repo_root,
    )
    if semgrep_proc is not None:
        executed_scanners.append("semgrep")
        all_findings.extend(parse_semgrep_output(semgrep_proc.stdout, repo_root))

    # 2. Gitleaks (secret detection in directory without requiring git history)
    gitleaks_report = repo_root / ".sentinel_gitleaks.json"
    gitleaks_proc = _run_command(
        [
            "gitleaks",
            "detect",
            "--no-git",
            "--source",
            ".",
            "--report-format",
            "json",
            "--report-path",
            str(gitleaks_report),
            "--exit-code",
            "0",
        ],
        cwd=repo_root,
    )
    if gitleaks_proc is not None:
        executed_scanners.append("gitleaks")
        if gitleaks_report.is_file():
            all_findings.extend(
                parse_gitleaks_output(
                    gitleaks_report.read_text(encoding="utf-8", errors="ignore"),
                    repo_root,
                )
            )
            gitleaks_report.unlink(missing_ok=True)

    # 3. Bandit (Python security analysis)
    bandit_proc = _run_command(
        ["bandit", "-r", ".", "-f", "json", "-q"],
        cwd=repo_root,
    )
    if bandit_proc is not None:
        executed_scanners.append("bandit")
        all_findings.extend(parse_bandit_output(bandit_proc.stdout, repo_root))

    # 4. OSV-Scanner (dependency vulnerability analysis)
    osv_proc = _run_command(
        ["osv-scanner", "scan", "source", "--format", "json", "-r", "."],
        cwd=repo_root,
    )
    if osv_proc is not None:
        executed_scanners.append("osv-scanner")
        all_findings.extend(parse_osv_output(osv_proc.stdout, repo_root))

    return all_findings, executed_scanners
