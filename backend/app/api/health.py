"""Health check routes for verifying API and database readiness."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import check_database_connection, get_db
from app.schemas.health import HealthResponse

router = APIRouter(prefix="/api", tags=["System"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    response: Response,
    db: Session = Depends(get_db),
) -> HealthResponse:
    """Check API availability and live PostgreSQL connectivity."""
    settings = get_settings()
    db_ok, db_error = check_database_connection(db)

    if not db_ok:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthResponse(
        status="healthy" if db_ok else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        database="connected" if db_ok else "disconnected",
        database_error=db_error,
        timestamp=datetime.now(timezone.utc),
    )
