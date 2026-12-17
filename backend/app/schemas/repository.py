"""Pydantic schemas for GitHub App installation and connected repositories."""

from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field


class GitHubInstallUrlResponse(BaseModel):
    """Install URL that sends a developer to GitHub to install the Sentinel App."""

    install_url: str
    app_slug: str


class GitHubRemoteRepository(BaseModel):
    """Repository metadata returned directly from a GitHub App installation."""

    github_repository_id: int
    name: str
    full_name: str
    default_branch: str
    private: bool
    html_url: str


class ConnectRepositoryRequest(BaseModel):
    """Payload to connect a GitHub repository to a Sentinel organization."""

    organization_id: uuid.UUID
    installation_id: int = Field(gt=0)
    github_repository_id: int = Field(gt=0)


class CommitSummary(BaseModel):
    """Latest commit metadata fetched from GitHub."""

    sha: str
    message: str
    author: str
    committed_at: str | None = None


class RepositoryResponse(BaseModel):
    """Connected repository record stored in PostgreSQL."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    organization_id: uuid.UUID
    github_repository_id: int
    name: str
    full_name: str
    default_branch: str
    installation_id: int | None
    connected_at: datetime


class RepositoryDetailResponse(RepositoryResponse):
    """Connected repository record enriched with live GitHub latest-commit info."""

    latest_commit: CommitSummary | None = None
