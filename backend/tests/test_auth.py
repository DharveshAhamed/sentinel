"""Automated unit and API tests for authentication utilities and guards."""

from fastapi.testclient import TestClient

from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.main import app

client = TestClient(app)


def test_password_hashing_roundtrip() -> None:
    hashed = hash_password("Sup3rS3curePass!")
    assert hashed != "Sup3rS3curePass!"
    assert verify_password("Sup3rS3curePass!", hashed) is True
    assert verify_password("WrongPassword!", hashed) is False


def test_jwt_encode_and_decode() -> None:
    token = create_access_token(
        user_id="11111111-1111-1111-1111-111111111111",
        email="dev@sentinel.local",
    )
    payload = decode_access_token(token)
    assert payload["sub"] == "11111111-1111-1111-1111-111111111111"
    assert payload["email"] == "dev@sentinel.local"


def test_me_requires_authentication() -> None:
    response = client.get("/api/auth/me")
    assert response.status_code == 401


def test_me_rejects_invalid_token() -> None:
    response = client.get(
        "/api/auth/me",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )
    assert response.status_code == 401
