"""Repository connection, metadata lookup, and GitHub webhook routes."""

import logging
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.permissions import get_current_user, require_organization_membership
from app.db.session import get_db
from app.models.auth import OrganizationMember, User
from app.models.repository import Repository
from app.schemas.repository import (
    CommitSummary,
    ConnectRepositoryRequest,
    GitHubInstallUrlResponse,
    GitHubRemoteRepository,
    RepositoryDetailResponse,
    RepositoryResponse,
)
from app.services.github_service import (
    get_latest_commit,
    list_installation_repositories,
    verify_webhook_signature,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/repositories", tags=["Repositories"])


@router.get("/github/install-url", response_model=GitHubInstallUrlResponse)
def get_github_install_url(
    _current_user: User = Depends(get_current_user),
) -> GitHubInstallUrlResponse:
    """Return the GitHub App installation URL for the frontend."""
    settings = get_settings()
    if not settings.github_app_slug:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GITHUB_APP_SLUG is not configured.",
        )
    return GitHubInstallUrlResponse(
        app_slug=settings.github_app_slug,
        install_url=f"https://github.com/apps/{settings.github_app_slug}/installations/new",
    )


@router.get(
    "/github/installations/{installation_id}/repos",
    response_model=list[GitHubRemoteRepository],
)
def get_installation_repos(
    installation_id: int,
    _current_user: User = Depends(get_current_user),
) -> list[GitHubRemoteRepository]:
    """List repositories accessible under a given GitHub App installation."""
    repos = list_installation_repositories(installation_id)
    return [GitHubRemoteRepository(**repo) for repo in repos]


@router.get("", response_model=list[RepositoryResponse])
def list_connected_repositories(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[Repository]:
    """List all connected repositories belonging to the user's organizations."""
    org_ids_stmt = select(OrganizationMember.organization_id).where(
        OrganizationMember.user_id == current_user.id
    )
    stmt = (
        select(Repository)
        .where(Repository.organization_id.in_(org_ids_stmt))
        .order_by(Repository.connected_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


@router.post(
    "/connect",
    response_model=RepositoryResponse,
    status_code=status.HTTP_201_CREATED,
)
def connect_repository(
    payload: ConnectRepositoryRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Repository:
    """Connect a GitHub repository to the user's organization after verifying access."""
    require_organization_membership(payload.organization_id, current_user, db)

    remote_repos = list_installation_repositories(payload.installation_id)
    matched = next(
        (
            r
            for r in remote_repos
            if r["github_repository_id"] == payload.github_repository_id
        ),
        None,
    )
    if matched is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found under the provided GitHub App installation.",
        )

    existing = db.execute(
        select(Repository).where(
            Repository.github_repository_id == payload.github_repository_id
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.organization_id != payload.organization_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This repository is already connected to another organization.",
            )
        # Refresh metadata if already connected to the same organization
        existing.name = matched["name"]
        existing.full_name = matched["full_name"]
        existing.default_branch = matched["default_branch"]
        existing.installation_id = payload.installation_id
        db.commit()
        db.refresh(existing)
        return existing

    repo = Repository(
        organization_id=payload.organization_id,
        github_repository_id=matched["github_repository_id"],
        name=matched["name"],
        full_name=matched["full_name"],
        default_branch=matched["default_branch"],
        installation_id=payload.installation_id,
    )
    db.add(repo)
    db.commit()
    db.refresh(repo)
    return repo


@router.get("/{repository_id}", response_model=RepositoryDetailResponse)
def get_repository_detail(
    repository_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RepositoryDetailResponse:
    """Return a connected repository's metadata plus its latest commit from GitHub."""
    repo = db.get(Repository, repository_id)
    if repo is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found.",
        )

    require_organization_membership(repo.organization_id, current_user, db)

    latest_commit_data = None
    if repo.installation_id is not None:
        raw_commit = get_latest_commit(
            repo.installation_id, repo.full_name, repo.default_branch
        )
        if raw_commit:
            latest_commit_data = CommitSummary(**raw_commit)

    return RepositoryDetailResponse(
        id=repo.id,
        organization_id=repo.organization_id,
        github_repository_id=repo.github_repository_id,
        name=repo.name,
        full_name=repo.full_name,
        default_branch=repo.default_branch,
        installation_id=repo.installation_id,
        connected_at=repo.connected_at,
        latest_commit=latest_commit_data,
    )


@router.post("/webhooks/github", status_code=status.HTTP_200_OK)
async def github_webhook(
    request: Request,
    x_github_event: str | None = Header(default=None),
    x_hub_signature_256: str | None = Header(default=None),
) -> dict[str, str]:
    """Receive and verify signed GitHub App webhook deliveries."""
    raw_body = await request.body()
    if not verify_webhook_signature(raw_body, x_hub_signature_256):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook signature.",
        )

    event_name = x_github_event or "unknown"
    payload = await request.json()

    if event_name == "ping":
        return {"status": "ok", "event": "ping"}

    if event_name == "push":
        repo_name = payload.get("repository", {}).get("full_name", "unknown")
        commit_sha = payload.get("after", "")
        logger.info("Received push webhook for %s (commit %s)", repo_name, commit_sha[:7])
        return {"status": "received", "event": "push", "repository": repo_name}

    logger.info("Received unhandled GitHub webhook event: %s", event_name)
    return {"status": "ignored", "event": event_name}
