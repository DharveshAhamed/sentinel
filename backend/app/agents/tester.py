"""Testing and Validation Agent: applies approved patches in a temp workspace,
re-runs security scanners before/after, and executes tests in a Docker sandbox.
"""

from datetime import datetime, timezone
import logging
from pathlib import Path
import tempfile

from sqlalchemy.orm import Session

from app.agents.orchestrator import ensure_default_agents
from app.models.agent import AgentLog, AgentTask
from app.models.remediation import RemediationProposal, ValidationResult
from app.models.repository import Repository, Scan, Vulnerability
from app.services.github_service import download_repository_archive
from app.services.sandbox_service import run_tests_in_sandbox
from app.services.scan_service import run_all_scanners

logger = logging.getLogger(__name__)


def apply_patch_safely(
    repo_root: Path,
    affected_file: str,
    original_snippet: str,
    proposed_patch: str,
) -> tuple[bool, str]:
    """Safely apply a snippet replacement inside repo_root (rejecting path traversal)."""
    root_resolved = repo_root.resolve()
    target = (root_resolved / affected_file).resolve()

    if not str(target).startswith(str(root_resolved) + "/"):
        return False, "Rejected unsafe affected_file path outside repository root."
    if not target.is_file():
        return False, f"Target file '{affected_file}' was not found in repository snapshot."

    content = target.read_text(encoding="utf-8", errors="ignore")
    clean_original = original_snippet.strip()
    clean_patch = proposed_patch.strip()

    if not clean_original or clean_original.startswith("# "):
        return False, "No exact original code snippet available for automatic patch application."
    if clean_original not in content:
        return False, "Original snippet did not match current file contents verbatim."

    updated = content.replace(clean_original, clean_patch, 1)
    target.write_text(updated, encoding="utf-8")
    return True, f"Applied proposed patch cleanly to {affected_file}."


def _has_matching_finding(
    findings: list, rule_id: str, affected_file: str
) -> bool:
    """Check whether the original scanner rule still triggers on the affected file."""
    target_norm = affected_file.lstrip("./")
    return any(
        f.rule_id == rule_id and f.affected_file.lstrip("./") == target_norm
        for f in findings
    )


def validate_remediation(
    proposal: RemediationProposal,
    vuln: Vulnerability,
    scan: Scan,
    repo: Repository,
    db: Session,
) -> ValidationResult:
    """Execute end-to-end validation for an approved remediation proposal."""
    agents_by_type = ensure_default_agents(db)
    tester_agent = agents_by_type["tester"]

    task = AgentTask(
        scan_id=scan.id,
        agent_id=tester_agent.id,
        task_status="running",
        input_data={
            "remediation_id": str(proposal.id),
            "vulnerability_id": str(vuln.id),
            "affected_file": vuln.affected_file,
        },
        started_at=datetime.now(timezone.utc),
    )
    db.add(task)
    db.flush()
    db.add(
        AgentLog(
            task_id=task.id,
            log_level="INFO",
            message=f"Starting sandbox validation for {vuln.affected_file} ({vuln.rule_id}).",
        )
    )
    db.commit()

    log_lines: list[str] = []
    scanner_status = "error"
    test_status = "not_run"

    try:
        if repo.installation_id is None:
            raise ValueError("Repository has no GitHub App installation ID.")

        with tempfile.TemporaryDirectory(prefix="sentinel_validate_") as tmp_dir:
            repo_root = download_repository_archive(
                installation_id=repo.installation_id,
                full_name=repo.full_name,
                ref=scan.branch,
                destination=Path(tmp_dir),
            )

            # 1. Baseline security scan before patch
            before_findings, _ = run_all_scanners(repo_root)
            before_present = _has_matching_finding(
                before_findings, vuln.rule_id, vuln.affected_file
            )
            log_lines.append(
                f"[Before] Total findings: {len(before_findings)} | Target rule present: {before_present}"
            )

            # 2. Apply approved patch safely
            snippet = str((vuln.evidence or {}).get("code_snippet") or "")
            applied, patch_msg = apply_patch_safely(
                repo_root=repo_root,
                affected_file=vuln.affected_file,
                original_snippet=snippet,
                proposed_patch=proposal.proposed_patch,
            )
            log_lines.append(f"[Patch] {patch_msg}")

            if not applied:
                scanner_status = "patch_not_applied"
                test_status = "skipped_patch_not_applied"
            else:
                # 3. After-patch security scan comparison
                after_findings, _ = run_all_scanners(repo_root)
                after_present = _has_matching_finding(
                    after_findings, vuln.rule_id, vuln.affected_file
                )
                log_lines.append(
                    f"[After] Total findings: {len(after_findings)} | Target rule present: {after_present}"
                )
                scanner_status = "still_vulnerable" if after_present else "passed"

                # 4. Run repository tests in hardened Docker sandbox
                test_status, sandbox_out = run_tests_in_sandbox(repo_root)
                log_lines.append(f"[Sandbox Tests: {test_status}]\n{sandbox_out}")

        validation = ValidationResult(
            remediation_id=proposal.id,
            test_status=test_status,
            scanner_status=scanner_status,
            test_output="\n\n".join(log_lines),
        )
        db.add(validation)

        # Only mark as validated if scanner confirms fix AND tests did not fail
        if scanner_status == "passed" and test_status in {"passed", "no_tests_found"}:
            proposal.status = "validated"
            vuln.status = "validated"
        elif scanner_status == "still_vulnerable" or test_status in {"failed", "timeout"}:
            proposal.status = "validation_failed"
        else:
            proposal.status = "needs_review"

        task.task_status = "completed"
        task.output_data = {
            "scanner_status": scanner_status,
            "test_status": test_status,
            "remediation_status": proposal.status,
        }
        task.completed_at = datetime.now(timezone.utc)
        db.add(
            AgentLog(
                task_id=task.id,
                log_level="INFO",
                message=f"Validation finished: scanner={scanner_status}, tests={test_status}.",
            )
        )
        db.commit()
        db.refresh(validation)
        return validation
    except Exception as exc:
        logger.exception("Validation failed for remediation %s", proposal.id)
        task.task_status = "failed"
        task.output_data = {"error": str(exc)}
        task.completed_at = datetime.now(timezone.utc)
        db.add(AgentLog(task_id=task.id, log_level="ERROR", message=str(exc)))
        db.commit()
        raise
