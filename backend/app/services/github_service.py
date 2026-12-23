"""GitHub App authentication, repository metadata, commit lookup, and webhook verification."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
from pathlib import Path
from typing import Any
import io
import zipfile

from fastapi import HTTPException, status
import httpx
import jwt

from app.core.config import get_settings

GITHUB_API_BASE = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"


def _load_private_key() -> str:
    """Load the GitHub App PEM private key from disk."""
    settings = get_settings()
    key_path = Path(settings.github_app_private_key_path)
    if not key_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub App private key file is missing on the server.",
        )
    return key_path.read_text(encoding="utf-8")


def create_app_jwt() -> str:
    """Sign a short-lived RS256 JWT authenticating Sentinel as the GitHub App."""
    settings = get_settings()
    if not settings.github_app_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GITHUB_APP_ID is not configured.",
        )

    now = datetime.now(timezone.utc)
    payload = {
        # Backdate iat by 60s to tolerate minor clock drift with GitHub servers
        "iat": int((now - timedelta(seconds=60)).timestamp()),
        "exp": int((now + timedelta(minutes=9)).timestamp()),
        "iss": settings.github_app_id,
    }
    return jwt.encode(payload, _load_private_key(), algorithm="RS256")


def _github_headers(token: str) -> dict[str, str]:
    """Build standard GitHub REST API headers."""
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": "Sentinel-Security-Platform",
    }


def get_installation_token(installation_id: int) -> str:
    """Exchange the App JWT for a scoped 1-hour installation access token."""
    app_jwt = create_app_jwt()
    url = f"{GITHUB_API_BASE}/app/installations/{installation_id}/access_tokens"

    with httpx.Client(timeout=15.0) as client:
        response = client.post(url, headers=_github_headers(app_jwt))

    if response.status_code != status.HTTP_201_CREATED:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to obtain GitHub installation token (HTTP {response.status_code}).",
        )
    return str(response.json()["token"])


def list_installation_repositories(installation_id: int) -> list[dict[str, Any]]:
    """Return repositories accessible to a specific GitHub App installation."""
    token = get_installation_token(installation_id)
    url = f"{GITHUB_API_BASE}/installation/repositories"

    with httpx.Client(timeout=15.0) as client:
        response = client.get(
            url,
            headers=_github_headers(token),
            params={"per_page": 100},
        )

    if response.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to list GitHub repositories (HTTP {response.status_code}).",
        )

    repos = response.json().get("repositories", [])
    return [
        {
            "github_repository_id": repo["id"],
            "name": repo["name"],
            "full_name": repo["full_name"],
            "default_branch": repo.get("default_branch", "main"),
            "private": bool(repo.get("private", False)),
            "html_url": repo.get("html_url", ""),
        }
        for repo in repos
    ]


def get_latest_commit(
    installation_id: int, full_name: str, branch: str
) -> dict[str, Any] | None:
    """Fetch the latest commit SHA, message, author, and timestamp for a branch."""
    token = get_installation_token(installation_id)
    url = f"{GITHUB_API_BASE}/repos/{full_name}/commits/{branch}"

    with httpx.Client(timeout=15.0) as client:
        response = client.get(url, headers=_github_headers(token))

    if response.status_code != status.HTTP_200_OK:
        return None

    data = response.json()
    commit_info = data.get("commit", {})
    author_info = commit_info.get("author", {})
    return {
        "sha": data.get("sha", ""),
        "message": commit_info.get("message", "").splitlines()[0]
        if commit_info.get("message")
        else "",
        "author": author_info.get("name", "Unknown"),
        "committed_at": author_info.get("date"),
    }


def verify_webhook_signature(
    payload_body: bytes, signature_header: str | None, secret: str | None = None
) -> bool:
    """Verify GitHub's X-Hub-Signature-256 HMAC header in constant time."""
    webhook_secret = secret if secret is not None else get_settings().github_webhook_secret
    if not webhook_secret or not signature_header:
        return False
    if not signature_header.startswith("sha256="):
        return False

    expected_mac = hmac.new(
        webhook_secret.encode("utf-8"),
        msg=payload_body,
        digestmod=hashlib.sha256,
    ).hexdigest()
    expected_header = f"sha256={expected_mac}"
    return hmac.compare_digest(expected_header, signature_header)

def download_repository_archive(
    installation_id: int,
    full_name: str,
    ref: str,
    destination: Path,
) -> Path:
    """Download and safely extract a repository zipball into destination.

    Uses GitHub's short-lived installation token and rejects any archive member
    that attempts path traversal (Zip Slip). Returns the extracted repo root.
    """
    token = get_installation_token(installation_id)
    url = f"{GITHUB_API_BASE}/repos/{full_name}/zipball/{ref}"

    with httpx.Client(timeout=60.0, follow_redirects=True) as client:
        response = client.get(url, headers=_github_headers(token))

    if response.status_code != status.HTTP_200_OK:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to download repository archive (HTTP {response.status_code}).",
        )

    dest_resolved = destination.resolve()
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        for member in archive.infolist():
            target_path = (dest_resolved / member.filename).resolve()
            if not str(target_path).startswith(str(dest_resolved) + "/") and target_path != dest_resolved:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Repository archive contained an unsafe file path.",
                )
        archive.extractall(dest_resolved)

    # GitHub zipballs wrap files inside a single top-level directory
    entries = [p for p in dest_resolved.iterdir() if p.is_dir()]
    return entries[0] if len(entries) == 1 else dest_resolved

