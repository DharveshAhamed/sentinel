"""Automated tests for GitHub webhook signature verification and repo route guards."""

import hashlib
import hmac

from fastapi.testclient import TestClient

from app.main import app
from app.services.github_service import verify_webhook_signature

client = TestClient(app)


def test_verify_webhook_signature_valid() -> None:
    secret = "test-webhook-secret"
    body = b'{"zen":"Keep it logically awesome."}'
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    assert verify_webhook_signature(body, sig, secret=secret) is True


def test_verify_webhook_signature_invalid() -> None:
    assert (
        verify_webhook_signature(b'{"a":1}', "sha256=deadbeef", secret="test-secret")
        is False
    )
    assert verify_webhook_signature(b'{"a":1}', None, secret="test-secret") is False


def test_repositories_require_auth() -> None:
    response = client.get("/api/repositories")
    assert response.status_code == 401


def test_webhook_rejects_missing_signature() -> None:
    response = client.post("/api/repositories/webhooks/github", json={"zen": "hi"})
    assert response.status_code == 401
