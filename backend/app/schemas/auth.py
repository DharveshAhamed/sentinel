"""Pydantic schemas for authentication requests and responses."""

from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class RegisterRequest(BaseModel):
    """Payload to register a new user and create their initial organization."""

    name: str = Field(min_length=2, max_length=255)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    organization_name: str | None = Field(default=None, min_length=2, max_length=255)


class LoginRequest(BaseModel):
    """Payload to authenticate an existing user."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class OrganizationSummary(BaseModel):
    """Compact organization info returned alongside a user profile."""

    id: uuid.UUID
    name: str
    role: str


class UserResponse(BaseModel):
    """Public user profile returned by auth endpoints (never includes password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: EmailStr
    created_at: datetime
    organizations: list[OrganizationSummary]


class AuthTokenResponse(BaseModel):
    """JWT access token and authenticated user profile."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserResponse
