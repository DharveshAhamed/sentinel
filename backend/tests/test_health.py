"""Automated tests for the /api/health endpoint."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_endpoint() -> None:
    response = client.get("/")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "running"
    assert body["docs"] == "/docs"


def test_health_check_connected(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.api.health.check_database_connection",
        lambda _db: (True, None),
    )
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "healthy"
    assert body["database"] == "connected"
    assert body["database_error"] is None


def test_health_check_degraded(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.api.health.check_database_connection",
        lambda _db: (False, "OperationalError"),
    )
    response = client.get("/api/health")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["database"] == "disconnected"
    assert body["database_error"] == "OperationalError"
