"""Automated tests for Docker sandbox hardening, safe patching, and validation guards."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.agents.tester import apply_patch_safely
from app.main import app
from app.services.sandbox_service import build_docker_test_command

client = TestClient(app)


def test_docker_sandbox_command_enforces_hardening_flags(tmp_path: Path) -> None:
    cmd = build_docker_test_command(tmp_path, runtime="python")
    assert "--rm" in cmd
    assert "--network" in cmd and "none" in cmd
    assert "--read-only" in cmd
    assert "--cap-drop" in cmd and "ALL" in cmd
    assert "--memory" in cmd and "512m" in cmd
    assert "--pids-limit" in cmd and "128" in cmd
    assert "no-new-privileges" in cmd
    # Ensure host Docker socket is never mounted
    assert not any("docker.sock" in arg for arg in cmd)


def test_apply_patch_safely_replaces_exact_snippet_and_blocks_traversal(
    tmp_path: Path,
) -> None:
    target = tmp_path / "utils.py"
    target.write_text("result = eval(user_input)\n", encoding="utf-8")

    ok, _msg = apply_patch_safely(
        repo_root=tmp_path,
        affected_file="utils.py",
        original_snippet="result = eval(user_input)",
        proposed_patch="result = ast.literal_eval(user_input)",
    )
    assert ok is True
    assert "ast.literal_eval" in target.read_text(encoding="utf-8")

    # Path traversal must be rejected
    bad_ok, bad_msg = apply_patch_safely(
        repo_root=tmp_path,
        affected_file="../../etc/passwd",
        original_snippet="root",
        proposed_patch="hacked",
    )
    assert bad_ok is False
    assert "unsafe" in bad_msg.lower()


def test_validate_route_requires_auth() -> None:
    response = client.post(
        "/api/remediation/11111111-1111-1111-1111-111111111111/validate"
    )
    assert response.status_code == 401
