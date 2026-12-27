"""FastAPI application entry point for Sentinel."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.agents import router as agents_router
from app.api.auth import router as auth_router
from app.api.health import router as health_router
from app.api.remediation import router as remediation_router
from app.api.repositories import router as repositories_router
from app.api.scans import router as scans_router
from app.core.config import get_settings

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Autonomous AI Security Workforce for Software Development",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(repositories_router)
app.include_router(scans_router)
app.include_router(agents_router)
app.include_router(remediation_router)


@app.get("/", tags=["System"])
def root() -> dict[str, str]:
    """Basic root endpoint pointing developers to interactive API docs."""
    return {
        "service": settings.app_name,
        "status": "running",
        "docs": "/docs",
    }
