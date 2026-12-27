"""Hardened disposable Docker sandbox for executing untrusted repository test suites."""

import json
import logging
from pathlib import Path
import shutil
import subprocess

logger = logging.getLogger(__name__)

SANDBOX_TIMEOUT_SECONDS = 120
PYTHON_SANDBOX_IMAGE = "python:3.12-slim"
NODE_SANDBOX_IMAGE = "node:22-alpine"


def detect_test_runtime(repo_root: Path) -> str | None:
    """Detect whether the repository contains a Python or Node test suite."""
    has_python_tests = (
        (repo_root / "pytest.ini").is_file()
        or (repo_root / "tests").is_dir()
        or any(repo_root.glob("test_*.py"))
    )
    if has_python_tests:
        return "python"

    pkg_json = repo_root / "package.json"
    if pkg_json.is_file():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8", errors="ignore"))
            scripts = data.get("scripts", {})
            if isinstance(scripts, dict) and "test" in scripts:
                return "node"
        except json.JSONDecodeError:
            pass

    return None


def build_docker_test_command(repo_root: Path, runtime: str) -> list[str]:
    """Build a hardened, network-disabled, read-only Docker command for test execution."""
    base_cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        "none",
        "--memory",
        "512m",
        "--cpus",
        "1.0",
        "--pids-limit",
        "128",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--read-only",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,size=128m",
        "-e",
        "PYTHONDONTWRITEBYTECODE=1",
        "-v",
        f"{repo_root.resolve()}:/workspace:ro",
        "-w",
        "/workspace",
    ]

    if runtime == "python":
        return base_cmd + [
            PYTHON_SANDBOX_IMAGE,
            "python3",
            "-m",
            "unittest",
            "discover",
            "-v",
        ]
    return base_cmd + [
        NODE_SANDBOX_IMAGE,
        "npm",
        "test",
        "--",
        "--watchAll=false",
    ]


def is_docker_available() -> bool:
    """Return True if the Docker CLI and daemon are reachable."""
    if shutil.which("docker") is None:
        return False
    try:
        probe = subprocess.run(
            ["docker", "info"],
            capture_output=True,
            text=True,
            timeout=5,
            shell=False,
            check=False,
        )
        return probe.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def run_tests_in_sandbox(repo_root: Path) -> tuple[str, str]:
    """Execute detected repository tests inside a hardened disposable Docker container.

    Returns (test_status, output_log). Never runs untrusted tests on the host OS.
    """
    runtime = detect_test_runtime(repo_root)
    if runtime is None:
        return "no_tests_found", "No Python or Node test suite was detected in this repository."

    if not is_docker_available():
        return (
            "skipped_docker_unavailable",
            "Docker daemon is not running. Untrusted repository tests were NOT executed on the host for safety.",
        )

    cmd = build_docker_test_command(repo_root, runtime)
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            shell=False,
            check=False,
        )
        combined = f"{proc.stdout}\n{proc.stderr}".strip()[-4000:]
        if proc.returncode == 0:
            return "passed", combined or "All sandbox tests passed."
        return "failed", combined or f"Sandbox test runner exited with code {proc.returncode}."
    except subprocess.TimeoutExpired:
        return "timeout", f"Sandbox test execution timed out after {SANDBOX_TIMEOUT_SECONDS}s."
    except OSError as exc:
        logger.error("Docker sandbox execution failed: %s", exc)
        return "error", str(exc)
